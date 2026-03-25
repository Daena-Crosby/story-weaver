export function AdvancedPage(){
  return <div className='page'><h2>Phase 2-6 Roadmap Workbench</h2>
    <div className='card'><h3>Phase 2: Persistence/Auth</h3><p>Supabase integration point prepared via env vars (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY).</p></div>
    <div className='card'><h3>Phase 3: Enhanced Editing</h3><p>Rich text + export + drag/drop queued; current editor is textarea baseline.</p></div>
    <div className='card'><h3>Phase 4: Visual Tools</h3><p>Map builder UI scaffolded, ready for canvas engine integration.</p></div>
    <div className='card'><h3>Phase 5: AI/Collaboration</h3><p>Pluggable service layer recommended for provider swaps and realtime collaboration.</p></div>
    <div className='card'><h3>Phase 6: Advanced Features</h3><p>Cross-book search already present; series/templates/theme/offline/shortcuts pending.</p></div>
  </div>;
}
