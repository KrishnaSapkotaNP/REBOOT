import React, { useCallback, useEffect, useRef, useState } from 'react';

const labels = { submitted: 'Submitted', verified: 'Verified', dispatched: 'Supplies dispatched' };
const nextStep = {
  submitted: { status: 'verified', label: 'Verify request' },
  verified: { status: 'dispatched', label: 'Mark supplies dispatched' },
};

export function LivelihoodQueue({ api }) {
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState('');
  const connection = useRef(null);
  const rowKey = row => `${row.created_by}/${row.id}`;

  const refresh = useCallback(async () => {
    const current = connection.current;
    if (!current || current.refreshing || current.saving) return;
    const { signal } = current.controller;
    current.refreshing = true;
    const version = current.revision;
    try {
      const data = await api('/livelihood/queue', 'GET', undefined, signal);
      if (signal.aborted || current.revision !== version) return;
      setRows(data);
      setLoaded(true);
      setError('');
    } catch (error) {
      if (!signal.aborted && current.revision === version) setError(error.message);
    } finally {
      current.refreshing = false;
    }
  }, [api]);

  useEffect(() => {
    const controller = new AbortController();
    connection.current = { controller, refreshing: false, saving: false, revision: 0 };
    setSaving('');
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => {
      controller.abort();
      connection.current = null;
      clearInterval(timer);
    };
  }, [refresh]);

  async function advance(row, status) {
    const current = connection.current;
    if (!current || current.saving) return;
    current.saving = true;
    current.revision++;
    const { signal } = current.controller;
    const key = rowKey(row);
    setSaving(key);
    setNotice('');
    try {
      const saved = await api(`/livelihood/queue/${key}/status`, 'PATCH', { status }, signal);
      if (signal.aborted) return;
      setRows(previous => previous.map(item => rowKey(item) === key ? saved : item));
      setNotice(`${saved.item} · ${labels[saved.status]}`);
    } catch (error) {
      if (!signal.aborted) setNotice(error.message);
    } finally {
      current.saving = false;
      if (!signal.aborted) {
        setSaving('');
        void refresh();
      }
    }
  }

  return <section className="card">
    <div className="spread">
      <h2>Livelihood recovery requests</h2>
      <button className="secondary" onClick={() => void refresh()}>Refresh work supply requests</button>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!error && !rows.length && <p className="muted">{loaded ? 'No work supply requests yet.' : 'Loading requests…'}</p>}
    {rows.map(row => {
      const step = nextStep[row.status];
      return <article className="card detail" key={rowKey(row)}>
        <div className="spread">
          <h3>{row.item}</h3><span className="pill">{labels[row.status]}</span>
        </div>
        <p>{row.occupation} · {row.location_text}</p>
        <p className="message">{row.details}</p>
        {step && <button disabled={!!saving} onClick={() => void advance(row, step.status)}>
          {saving === rowKey(row) ? 'Saving…' : step.label}
        </button>}
      </article>;
    })}
  </section>;
}
