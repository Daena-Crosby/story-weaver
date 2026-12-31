import type { ReactNode } from 'react';
import { Wordmark } from '../../components/layout/Wordmark';

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-5 py-8">
      <Wordmark />
      <main className="mt-10 space-y-6 text-[15px] leading-7 [&_h2]:mb-2 [&_h2]:text-2xl">
        <h1 className="page-title">{title}</h1>
        <p className="border border-oxblood p-3 text-sm">Draft for the operator’s legal review. It describes how the software behaves and is not legal advice.</p>
        {children}
      </main>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <Page title="Privacy notice">
      <section><h2>What is stored</h2><p>Your email address, an optional display name, your preferences and time zone, and the projects you create: manuscripts, characters, plot, world entries, maps and images. Writing sessions, daily word totals and an activity log record when things changed, not the text you typed.</p><p>If you sign in with Google or Microsoft, they send your email address, name and, in some cases, a picture address. Story Weavers never receives your password with them.</p><p>If you turn on browser notifications, the address your browser’s push service gives is stored until you turn them off or sign out. Reminders contain only the number of words remaining.</p></section>
      <section><h2>Where it is stored</h2><p>In the operator’s Supabase database and private file storage. Images are reached only through short-lived signed links. While a change is waiting to be saved, a recovery copy is kept in your browser and removed once the server confirms it.</p></section>
      <section><h2>AI assistance</h2><p>Nothing is sent to an AI provider unless you open an AI action, choose the records to include and consent. That selection and your request are then sent to the configured provider (Hugging Face Inference Providers or a dedicated endpoint). Prompts and replies are not kept by Story Weavers; the provider’s own retention terms apply. You can turn AI off in account settings.</p><p>Your work is not used to train models by Story Weavers, and it is not sold.</p></section>
      <section><h2>Monitoring</h2><p>If the operator enables error monitoring, technical details of failures are collected without manuscript text or keystrokes.</p></section>
      <section><h2>Export and deletion</h2><p>You can export your manuscripts and all project data at any time. Deleting a project or your account removes it from the live database and storage. Copies may remain in encrypted database backups until they expire under the operator’s backup retention schedule.</p></section>
    </Page>
  );
}

export function TermsPage() {
  return (
    <Page title="Terms of use">
      <section><h2>Your work</h2><p>You keep all rights to what you write and upload. You grant the operator only what is needed to store it and show it to you.</p></section>
      <section><h2>Acceptable use</h2><p>Do not upload unlawful material, attempt to reach other people’s accounts, or abuse the AI or storage services.</p></section>
      <section><h2>AI output</h2><p>Suggestions may be inaccurate, unoriginal or unsuitable. Review anything before you use it, and check the licence of the configured model for commercial use.</p></section>
      <section><h2>Availability</h2><p>Keep your own copies of important work. The export tools exist for that purpose.</p></section>
    </Page>
  );
}
