import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Field, Modal } from '../../components/ui';
import { OAUTH_PROVIDERS, signInMethods, signInWithProvider } from '../../services/authProviders';
import { invokeFunction } from '../../services/assets';
import { friendlyError } from '../../services/errors';
import { useAuth, useUser } from '../auth/AuthProvider';

/** Marks the address to return to after confirming identity with a provider. */
const REOPEN = 'delete';

export function DeleteAccount() {
  const user = useUser();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { hasPassword, oauth } = signInMethods(user.identities);
  const [open, setOpen] = useState(() => params.has(REOPEN));
  const [password, setPassword] = useState('');
  const [word, setWord] = useState('');
  const [problem, setProblem] = useState<string>();
  const [confirmIdentity, setConfirmIdentity] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      await invokeFunction('delete-account', { confirm: word, ...(hasPassword ? { password } : {}) });
      await signOut();
      navigate('/', { replace: true });
      toast.success('Your account and its contents have been deleted.');
    } catch (error) {
      const failure = friendlyError(error);
      setConfirmIdentity(failure.code === 'reauthentication_required');
      setProblem(failure.message);
      setBusy(false);
    }
  };

  const reauthenticate = async () => {
    try {
      await signInWithProvider(oauth[0]!, `/account?${REOPEN}=1`, { reauthenticate: true });
    } catch (error) {
      setProblem(friendlyError(error).message);
    }
  };

  const openDialog = () => { setPassword(''); setWord(''); setProblem(undefined); setConfirmIdentity(false); setOpen(true); };

  return (
    <>
      <button type="button" className="btn btn-danger" onClick={openDialog}>Delete my account</button>
      <Modal open={open} onOpenChange={setOpen} title="Delete your account" description="Every project, manuscript, image and record is removed. Database backups expire on their own schedule. This cannot be undone.">
        <form className="space-y-3" onSubmit={submit}>
          {hasPassword ? (
            <Field label="Your password"><input className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          ) : null}
          <Field label="Type DELETE to confirm" error={problem}><input className="field" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" /></Field>
          <div className="flex flex-wrap gap-2">
            {confirmIdentity && oauth[0] ? <button type="button" className="btn" onClick={reauthenticate}>Sign in with {OAUTH_PROVIDERS[oauth[0]].label} again</button> : null}
            <button type="submit" className="btn btn-danger" disabled={busy || (hasPassword && !password) || word !== 'DELETE'}>{busy ? 'Deleting…' : 'Delete everything'}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
