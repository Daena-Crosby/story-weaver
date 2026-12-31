import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Field, Modal } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { isLocalStack, supabase } from '../../services/supabase';
import { friendlyError } from '../../services/errors';
import { useAuth } from '../auth/AuthProvider';

export function TwoStepSettings() {
  const client = useQueryClient();
  const confirm = useConfirm();
  const { refreshAssurance } = useAuth();
  const factors = useQuery({
    queryKey: ['mfa-factors'],
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw friendlyError(error);
      return data;
    },
    enabled: !isLocalStack,
  });
  const [enrolment, setEnrolment] = useState<{ id: string; qr: string; secret: string }>();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string>();

  if (isLocalStack) return <p className="text-sm text-muted">Two-step verification needs a Supabase project; it is not available in the local development stack.</p>;
  const verified = factors.data?.totp.find((f) => f.status === 'verified');

  const enrol = async () => {
    setProblem(undefined);
    for (const stale of factors.data?.all.filter((f) => f.status !== 'verified') ?? []) await supabase.auth.mfa.unenroll({ factorId: stale.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${Date.now()}` });
    if (error) toast.error(friendlyError(error).message);
    else setEnrolment({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrolment!.id, code: code.trim() });
    if (error) { setProblem(friendlyError(error).message); return; }
    setEnrolment(undefined);
    setCode('');
    await refreshAssurance();
    await client.invalidateQueries({ queryKey: ['mfa-factors'] });
    toast.success('Two-step verification is on.');
  };

  const disable = async () => {
    if (!(await confirm({ title: 'Turn off two-step verification?', message: 'Your account will be protected by your sign-in method alone.', danger: true, confirmLabel: 'Turn off' }))) return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: verified!.id });
    if (error) toast.error(friendlyError(error).message);
    else { await refreshAssurance(); await client.invalidateQueries({ queryKey: ['mfa-factors'] }); toast.success('Two-step verification is off.'); }
  };

  return (
    <div>
      <p className="text-sm">Two-step verification is <strong>{verified ? 'on' : 'off'}</strong>.</p>
      <button type="button" className="btn mt-2" onClick={verified ? disable : enrol} disabled={factors.isPending}>{verified ? 'Turn off' : 'Set up an authenticator app'}</button>
      <Modal open={Boolean(enrolment)} onOpenChange={(open) => { if (!open) setEnrolment(undefined); }} title="Set up an authenticator" description="Scan the code with your authenticator app, then enter the six digits it shows.">
        {enrolment ? (
          <form className="space-y-3" onSubmit={verify}>
            <img src={enrolment.qr} alt="QR code for your authenticator" className="mx-auto h-44 w-44 bg-white p-2" />
            <p className="break-all text-center text-xs text-muted">Or enter this key: {enrolment.secret}</p>
            <Field label="Six-digit code" error={problem}><input className="field" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
            <button type="submit" className="btn btn-primary" disabled={code.trim().length !== 6}>Turn on</button>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
