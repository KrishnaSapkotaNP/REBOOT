import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import './style.css';
import { LivelihoodQueue } from './LivelihoodQueue';

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = import.meta.env;
const auth = url && key ? createClient(url, key).auth : null;
const categories = { medical: 'Medical emergency', fire: 'Fire', flood: 'Flood', trapped: 'Trapped or stranded', shelter: 'Shelter', food: 'Food and essentials', other: 'Other support' };
const statuses = { reported: 'Reported', assigned: 'Assigned', in_progress: 'In progress', resolved: 'Resolved' };

function SignIn() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function login(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await auth.signInWithPassword({ email: data.get('email').trim(), password: data.get('password') });
      if (result.error) throw result.error;
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <main className="login card">
    <h1>REBOOT Relief Desk</h1>
    {auth ? <form onSubmit={login}>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      {error && <p role="alert" className="error">{error}</p>}
    </form> : <p>Configure the Supabase URL and publishable key to enable staff sign-in.</p>}
  </main>;
}

function ProxyReport({ api, onSaved, onCancel }) {
  const id = useRef(null);
  const location = useRef(null);
  const details = useRef(null);
  const recognition = useRef(null);
  const [listening, setListening] = useState('');
  const [voiceStatus, setVoiceStatus] = useState('');
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => {
    const active = recognition.current;
    recognition.current = null;
    active?.abort();
  }, []);

  function dictate(label, field) {
    if (recognition.current || !Recognition) return;
    const speech = new Recognition();
    speech.lang = 'en-IN';
    recognition.current = speech;
    setVoiceStatus('Listening…');
    setListening(label);

    function finish(message) {
      if (recognition.current !== speech) return;
      recognition.current = null;
      setListening('');
      setVoiceStatus(message);
    }

    let heard = false;
    speech.onresult = event => {
      if (recognition.current !== speech || !field.current) return;
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (!transcript) return;
      const input = field.current;
      input.value = [input.value.trimEnd(), transcript].filter(Boolean).join(' ').slice(0, input.maxLength);
      heard = true;
      setVoiceStatus('Review the transcription before saving.');
    };
    speech.onerror = event => finish(event.error === 'not-allowed'
      ? 'Allow the microphone in your browser, or type the report.'
      : 'Speech recognition is unavailable. You can type the report.');
    speech.onend = () => finish(heard
      ? 'Review the transcription before saving.'
      : 'No speech was captured. Try again or type the report.');

    try {
      speech.start();
    } catch {
      finish('Could not start the microphone. You can type the report.');
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || recognition.current) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      id.current ??= crypto.randomUUID();
      onSaved(await api('/requests', 'POST', { id: id.current, ...data }));
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <section className="card"><h2>New proxy report</h2>
    <form onSubmit={submit}>
      <label>Type of help<select name="category" defaultValue="" required><option value="" disabled>Select a category</option>
        {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Location or landmark<input ref={location} name="location_text" required maxLength={300} /></label>
      <label>What does the person need?<textarea ref={details} name="details" required rows={3} maxLength={600} /></label>
      {Recognition && <div className="actions" role="group" aria-label="Voice dictation">
        <button type="button" className="secondary" onClick={() => dictate('location', location)} disabled={busy || !!listening}>Dictate location</button>
        <button type="button" className="secondary" onClick={() => dictate('details', details)} disabled={busy || !!listening}>Dictate request</button>
        {listening && <button type="button" className="secondary" onClick={() => recognition.current?.stop()}>Stop dictation</button>}
      </div>}
      {voiceStatus && <p role="status">{voiceStatus}</p>}
      <div className="actions"><button disabled={busy || !!listening}>Save report</button>
        <button type="button" className="secondary" onClick={onCancel} disabled={busy}>Cancel</button></div>
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  </section>;
}

function Details({ row, staff, api, onChange }) {
  const [volunteers, setVolunteers] = useState(null);
  const [volunteer, setVolunteer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(work) {
    setBusy(true);
    setError('');
    try { await work(); } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  const path = `/requests/${row.id}`;
  const findVolunteers = async () => setVolunteers(await api(`${path}/volunteers`));
  const next = row.status === 'assigned' ? 'in_progress' : row.status === 'in_progress' ? 'resolved' : '';
  return <section className="card detail">
    <div className="spread"><h2>{categories[row.category]}</h2><b className={`pill ${row.status}`}>{statuses[row.status]}</b></div>
    <p className="muted">{row.source === 'helpline' ? 'Helpline call' : 'Proxy report'} · {new Date(row.created_at).toLocaleString()}</p>
    <h3>Reported location</h3><p>{row.location_text}</p>
    {row.latitude != null && <p className="muted">{row.latitude.toFixed(5)}, {row.longitude.toFixed(5)}</p>}
    <h3>Help needed</h3><p className="message">{row.details}</p>
    {row.caller_phone && <a href={`tel:${row.caller_phone}`}>Call back {row.caller_phone}</a>}
    {staff.role === 'coordinator' && row.status === 'reported' && <div className="assignment">
      <h3>Assign a volunteer</h3>
      {row.latitude == null && <p className="muted">Add confirmed coordinates to sort volunteers by distance.</p>}
      <form className="pin" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run(async () => {
          onChange(await api(`${path}/location`, 'PATCH', { latitude: Number(data.get('latitude')), longitude: Number(data.get('longitude')) }));
          await findVolunteers();
        });
      }}>
        <label>Latitude<input name="latitude" type="number" min="-90" max="90" step="any" required defaultValue={row.latitude ?? ''} /></label>
        <label>Longitude<input name="longitude" type="number" min="-180" max="180" step="any" required defaultValue={row.longitude ?? ''} /></label>
        <button className="secondary" disabled={busy}>Save location</button>
      </form>
      <button className="secondary" onClick={() => void run(findVolunteers)} disabled={busy}>Find nearby volunteers</button>
      {volunteers?.length === 0 && <p>No volunteer profiles have been added.</p>}
      {volunteers?.length > 0 && <form onSubmit={event => {
        event.preventDefault();
        if (volunteer) void run(async () => onChange(await api(`${path}/assign`, 'PATCH', { volunteer_id: volunteer })));
      }}>
        <label>Volunteer<select required value={volunteer} onChange={event => setVolunteer(event.target.value)}>
          <option value="">Choose a volunteer</option>
          {volunteers.map(person => <option key={person.id} value={person.id}>
            {person.name} · {person.distance_m == null ? 'Distance unavailable' : `about ${person.distance_m} m · GPS accuracy ${Math.round(person.accuracy_m)} m`}
          </option>)}
        </select></label>
        <button disabled={busy || !volunteer}>Send assignment</button>
      </form>}
    </div>}
    {staff.role === 'volunteer' && row.assigned_to === staff.user_id && next &&
      <button disabled={busy} onClick={() => void run(async () => onChange(await api(`${path}/status`, 'PATCH', { status: next })))}>
        {next === 'in_progress' ? 'Start helping' : 'Mark resolved'}
      </button>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}

function Desk({ session }) {
  const [staff, setStaff] = useState();
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [lastSync, setLastSync] = useState(null);
  const [status, setStatus] = useState('');
  const [locationStatus, setLocationStatus] = useState('');
  const [proxy, setProxy] = useState(false);
  const [showLivelihood, setShowLivelihood] = useState(false);
  const revision = useRef(0);
  const api = useCallback(async (path, method = 'GET', body, signal) => {
    const response = await fetch(`/api/relief${path}`, {
      method, signal, headers: { Authorization: `Bearer ${session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Could not reach the relief desk.');
    return result;
  }, [session.access_token]);
  const refresh = useCallback(async signal => {
    const current = ++revision.current;
    try {
      const data = await api('/requests', 'GET', undefined, signal);
      if (!signal?.aborted && current === revision.current) { setRows(data); setLastSync(new Date()); setStatus(''); }
    } catch (error) { if (!signal?.aborted && current === revision.current) setStatus(error.message); }
  }, [api]);
  useEffect(() => {
    const abort = new AbortController();
    let interval;
    void api('/me', 'GET', undefined, abort.signal).then(profile => {
      if (abort.signal.aborted) return;
      setStaff(profile);
      void refresh(abort.signal);
      interval = setInterval(() => void refresh(abort.signal), 10_000);
    }).catch(error => { if (!abort.signal.aborted) { setStaff(undefined); setRows([]); setStatus(error.message); } });
    return () => { abort.abort(); clearInterval(interval); };
  }, [api, refresh]);

  function update(row) {
    revision.current++;
    setRows(previous => [row, ...previous.filter(item => item.id !== row.id)].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
    setSelected(row.id);
  }
  function shareLocation() {
    if (!navigator.geolocation) return setLocationStatus('Location sharing requires HTTPS or localhost.');
    setLocationStatus('Getting a position…');
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        setStaff(await api('/location', 'PUT', { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }));
        setLocationStatus('Location shared for volunteer matching for 15 minutes.');
      } catch (error) { setLocationStatus(error.message); }
    }, () => setLocationStatus('Could not get a location. Check browser permission.'), {
      enableHighAccuracy: true, maximumAge: 0, timeout: 15_000,
    });
  }
  const query = search.trim().toLowerCase();
  const matching = rows.filter(item =>
    [categories[item.category], item.location_text, item.details].some(value => value?.toLowerCase().includes(query))
  );
  const visible = filter === 'all' ? matching : matching.filter(item => item.status === filter);
  const row = visible.find(item => item.id === selected) ?? visible[0];
  return <>
    <header className="top"><div><h1>REBOOT Relief Desk</h1>{staff && <p>{staff.display_name} · {staff.role}</p>}</div>
      <button className="secondary" onClick={() => void auth.signOut()}>Sign out</button></header>
    <main className="desk">
      {status && <p role="alert" className="error">{status}</p>}
      {!staff && !status && <p>Checking staff access…</p>}
      {staff && <>
        <div className="actions">
          <button onClick={() => setProxy(!proxy)}>{proxy ? 'Close proxy report' : 'New proxy report'}</button>
          <button className="secondary" onClick={() => void refresh()}>Refresh</button>
          {staff.role === 'coordinator' && (
            <button className="secondary" aria-expanded={showLivelihood} onClick={() => setShowLivelihood(!showLivelihood)}>
              {showLivelihood ? 'Hide livelihood requests' : 'Livelihood requests'}
            </button>
          )}
          {staff.role === 'volunteer' && <button className="secondary" onClick={shareLocation}>Share my location</button>}
        </div>
        <p className="muted">{status ? 'Sync interrupted' : lastSync ? <>Last synced {lastSync.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</> : 'Syncing requests…'}</p>
        {locationStatus && <p role="status">{locationStatus}</p>}
        {proxy && <ProxyReport api={api} onCancel={() => setProxy(false)} onSaved={saved => { update(saved); setFilter('all'); setSearch(''); setProxy(false); }} />}
        {staff.role === 'coordinator' && showLivelihood && <LivelihoodQueue api={api} />}
        <div className="workspace">
          <section className="card">
            <h2>{staff.role === 'coordinator' ? 'Relief requests' : 'My assignments and reports'}</h2>
            <label>Search requests
              <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Location, category or details" />
            </label>
            <div className="filters" role="group" aria-label="Filter requests by status">
              {Object.entries({ all: 'All', ...statuses }).map(([value, label]) =>
                <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                  {label} <span>{value === 'all' ? matching.length : matching.filter(item => item.status === value).length}</span>
                </button>
              )}
            </div>
            {!visible.length && <p className="muted" role="status">
              {status && !lastSync ? 'Requests are unavailable.' : !lastSync ? 'Loading requests…' : rows.length ? 'No requests match your filters.' : 'No requests yet.'}
            </p>}
            {visible.map(item => <button key={item.id} className="request" aria-pressed={row?.id === item.id} onClick={() => setSelected(item.id)}>
              <span><strong>{categories[item.category]}</strong><small>{item.location_text}</small></span>
              <b className={`pill ${item.status}`}>{statuses[item.status]}</b>
            </button>)}
          </section>
          {row && <Details key={row.id} row={row} staff={staff} api={api} onChange={update} />}
        </div>
      </>}
    </main>
  </>;
}

function App() {
  const [session, setSession] = useState(auth ? undefined : null);
  useEffect(() => {
    if (!auth) return;
    const { data: { subscription } } = auth.onAuthStateChange((_event, current) => setSession(current));
    return () => subscription.unsubscribe();
  }, []);
  if (session === undefined) return <main className="login card">Opening the relief desk…</main>;
  return session ? <Desk key={session.user.id} session={session} /> : <SignIn />;
}

createRoot(document.getElementById('root')).render(<App />);

