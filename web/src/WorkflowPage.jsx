import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, ChevronDown, ChevronRight, CircleAlert, KeyRound, Plus, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';

const money = value => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value || 0));
const dateTime = value => value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const stateLabel = state => ({ SUBMITTED: 'Awaiting review', APPROVED: 'Approved', REJECTED: 'Rejected', FULFILLED: 'PO issued' }[state] || state);

export default function WorkflowPage({ onDemo }) {
  const [token, setToken] = useState(() => sessionStorage.getItem('workflow-token') || '');
  const [tokenDraft, setTokenDraft] = useState(() => sessionStorage.getItem('workflow-token') || '');
  const [data, setData] = useState(null);
  const [inventory, setInventory] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [openAudit, setOpenAudit] = useState(null);
  const [audit, setAudit] = useState([]);
  const [form, setForm] = useState({ sku: '', qty: '1', amount: '' });

  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(`/api${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || `Request failed (${response.status})`);
    return body;
  }, [token]);

  const load = useCallback(async () => {
    if (!token) { setData(null); setInventory([]); return; }
    try {
      const result = await request('/requests');
      setData(result);
      setInventory(result.inventory || []);
      setError('');
      setForm(current => ({ ...current, sku: current.sku || result.inventory?.[0]?.sku || '' }));
    } catch (err) { setData(null); setError(err.message); }
  }, [request, token]);

  useEffect(() => { load(); }, [load]);
  const stockBySku = useMemo(() => Object.fromEntries(inventory.map(item => [item.sku, item])), [inventory]);
  const submit = async event => {
    event.preventDefault(); setBusy(true); setMessage(''); setError('');
    try {
      const item = stockBySku[form.sku];
      if (!item) throw new Error('Choose an inventory item first.');
      await request('/requests', { method: 'POST', body: JSON.stringify({ item: item.item, sku: form.sku, qty: Number(form.qty), amount: Number(form.amount) }) });
      setMessage('Request submitted for approval.'); setForm(current => ({ ...current, qty: '1', amount: '' })); await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const act = async (path, body = {}) => {
    setBusy(true); setError(''); setMessage('');
    try { await request(path, { method: 'POST', body: JSON.stringify(body) }); setMessage('Workflow updated.'); await load(); if (openAudit) await loadAudit(openAudit); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const loadAudit = async id => {
    try { setAudit(await request(`/requests/${id}/audit`)); }
    catch (err) { setError(err.message); }
  };
  const toggleAudit = async id => {
    if (openAudit === id) { setOpenAudit(null); return; }
    setOpenAudit(id); await loadAudit(id);
  };
  const changeToken = event => { event.preventDefault(); setToken(tokenDraft); if (tokenDraft) sessionStorage.setItem('workflow-token', tokenDraft); else sessionStorage.removeItem('workflow-token'); };
  const canReview = ['approver', 'admin'].includes(data?.role);
  const canIssue = ['purchasing', 'admin'].includes(data?.role);

  return <section className="workflow-page">
    <div className="workflow-heading"><div><div className="overline">ERP · PROCUREMENT</div><h1>Purchase <em>workflow.</em></h1><p>Submit requests, review spend, and receive approved stock with a traceable audit trail.</p></div><button className="workflow-refresh" onClick={load} disabled={!token}><RefreshCw size={14}/> Refresh</button></div>
    <form className="workflow-auth" onSubmit={changeToken}><KeyRound size={16}/><div className="workflow-auth-copy"><b>Workflow access</b><small>Use an API token configured for your role. It stays in this browser tab.</small></div><input type="password" autoComplete="off" placeholder="Paste access token" value={tokenDraft} onChange={event => setTokenDraft(event.target.value)} aria-label="Workflow access token"/><button className="workflow-connect" type="submit">Connect</button>{data&&<span className="workflow-role"><ShieldCheck size={13}/>{data.actor} · {data.role}</span>}</form>
    {error&&<div className="workflow-alert"><CircleAlert size={15}/>{error}</div>}
    {message&&<div className="workflow-success"><BadgeCheck size={15}/>{message}</div>}
    {!token&&<div className="workflow-empty"><KeyRound size={20}/><b>Welcome to Purchasing</b><p>Use a workflow token for real requests and inventory. New here? Explore a safe sample workflow first; demo changes never reach production.</p><button className="workflow-demo-launch" type="button" onClick={onDemo}><Sparkles size={14}/> Try the interactive demo <ArrowRight size={13}/></button><small className="workflow-token-help">Have a token? Paste it above to connect to production.</small></div>}
    {token&&data&&<>
      <div className="workflow-kpis"><div><span>OPEN REQUESTS</span><b>{data.requests.filter(item => item.status === 'SUBMITTED').length}</b></div><div><span>APPROVAL LIMIT</span><b>{money(data.approval_limit)}</b><small>Admin role can approve above this amount</small></div><div><span>INVENTORY SKUS</span><b>{inventory.length}</b></div></div>
      <div className="workflow-columns">
        <section className="workflow-card"><div className="workflow-card-heading"><div><span className="overline">PROCUREMENT</span><h2>Purchase requests</h2></div><span className="workflow-count">{data.requests.length} total</span></div>
          <form className="workflow-form" onSubmit={submit}><label>Item<select value={form.sku} onChange={event => setForm({ ...form, sku: event.target.value })} required>{inventory.map(item => <option key={item.sku} value={item.sku}>{item.item} · {item.sku}</option>)}</select></label><label>Quantity<input type="number" min="1" step="1" value={form.qty} onChange={event => setForm({ ...form, qty: event.target.value })} required/></label><label>Total amount (USD)<input type="number" min="0.01" step="0.01" placeholder="0.00" value={form.amount} onChange={event => setForm({ ...form, amount: event.target.value })} required/></label><button className="workflow-submit" type="submit" disabled={busy||!inventory.length}><Plus size={14}/> Submit</button></form>
          <div className="workflow-table-wrap"><table className="workflow-table"><thead><tr><th>REQUEST</th><th>ITEM</th><th>QTY</th><th>AMOUNT</th><th>STATUS</th><th>REQUESTER</th><th>ACTIONS</th></tr></thead><tbody>
            {data.requests.map(row => <React.Fragment key={row.id}><tr><td><button className="audit-toggle" onClick={() => toggleAudit(row.id)} aria-label={`Toggle audit log for request ${row.id}`}>{openAudit === row.id ? <ChevronDown size={13}/> : <ChevronRight size={13}/>}<code>PR-{String(row.id).padStart(4, '0')}</code></button><small className="workflow-date">{dateTime(row.created_at)}</small></td><td><b>{row.item}</b><small>{row.sku}</small></td><td>{row.qty}</td><td>{money(row.amount)}</td><td><span className={`workflow-badge ${row.status.toLowerCase()}`}>{stateLabel(row.status)}</span></td><td>{row.requester}</td><td><div className="workflow-actions">
              {canReview&&row.status==='SUBMITTED'&&row.requester!==data.actor&&<><button disabled={busy} onClick={() => act(`/requests/${row.id}/approve`)}>Approve</button><button className="reject" disabled={busy} onClick={() => { const reason = window.prompt('Optional rejection reason:'); if (reason !== null) act(`/requests/${row.id}/reject`, { reason }); }}>Reject</button></>}
              {canIssue&&row.status==='APPROVED'&&<button disabled={busy} onClick={() => act(`/requests/${row.id}/issue-po`)}>Issue PO</button>}
              {row.status==='SUBMITTED'&&row.requester===data.actor&&<span className="workflow-muted">Your request</span>}
            </div></td></tr>{openAudit===row.id&&<tr className="workflow-audit-row"><td colSpan="7"><div className="workflow-audit"><b>Approval history</b>{audit.length?audit.map((entry,index)=><div className="workflow-audit-entry" key={`${entry.timestamp}-${index}`}><span>{entry.from_state||'START'} <ArrowRight size={11}/> {entry.to_state}</span><span>{entry.actor}</span><time>{dateTime(entry.timestamp)}</time>{entry.note&&<small>{entry.note}</small>}</div>):<small>No audit entries yet.</small>}</div></td></tr>}</React.Fragment>)}
          </tbody></table>{!data.requests.length&&<div className="workflow-table-empty">No requests yet. Submit one above to start the workflow.</div>}</div>
        </section>
        <section className="workflow-card workflow-stock"><div className="workflow-card-heading"><div><span className="overline">ON-HAND</span><h2>Current stock</h2></div><span className="workflow-count">{inventory.length} SKUs</span></div><div className="workflow-stock-list">{inventory.map(item=><div className="workflow-stock-item" key={item.sku}><div><b>{item.item}</b><small>{item.sku}</small></div><strong>{item.stock_qty}<small>units</small></strong></div>)}</div><p className="workflow-stock-note">Stock increases only after an approved request is fulfilled by purchasing.</p></section>
      </div>
    </>}
  </section>;
}
