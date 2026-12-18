import React, { useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, ChevronDown, ChevronRight, RotateCcw, ShieldCheck, Sparkles } from 'lucide-react';

const startingInventory = [
  { sku: 'BRK-PAD-01', item: 'Front brake pad set', stock_qty: 18 },
  { sku: 'OIL-FLT-01', item: 'Oil filter', stock_qty: 42 },
  { sku: 'AIR-FLT-01', item: 'Engine air filter', stock_qty: 26 },
  { sku: 'BAT-12V-01', item: '12V vehicle battery', stock_qty: 9 },
];

const startingRequests = [
  {
    id: 'DEMO-1042', requester: 'Maya Chen', item: 'Front brake pad set', sku: 'BRK-PAD-01', qty: 2, amount: 129.5,
    status: 'SUBMITTED', created_at: 'Today, 9:42 AM',
    audit: [{ actor: 'Maya Chen', from_state: null, to_state: 'SUBMITTED', note: 'Sample request submitted' }],
  },
  {
    id: 'DEMO-1041', requester: 'Jordan Lee', item: 'Oil filter', sku: 'OIL-FLT-01', qty: 6, amount: 54,
    status: 'APPROVED', created_at: 'Today, 9:18 AM',
    audit: [
      { actor: 'Jordan Lee', from_state: null, to_state: 'SUBMITTED', note: 'Sample request submitted' },
      { actor: 'Sam Rivera', from_state: 'SUBMITTED', to_state: 'APPROVED', note: '' },
    ],
  },
];

const people = {
  requester: { actor: 'You · Requester', description: 'Submit a sample request and follow its status.' },
  approver: { actor: 'You · Approver', description: 'Review requests from other people and record an approval or rejection.' },
  purchasing: { actor: 'You · Purchasing', description: 'Issue a PO for an approved request and receive the stock.' },
  admin: { actor: 'You · Admin', description: 'Explore every step of the sample workflow.' },
};

const money = value => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value || 0));
const stateLabel = state => ({ SUBMITTED: 'Awaiting review', APPROVED: 'Approved', REJECTED: 'Rejected', FULFILLED: 'PO issued' }[state] || state);

export default function WorkflowDemo({ onExit }) {
  const [inventory, setInventory] = useState(startingInventory);
  const [requests, setRequests] = useState(startingRequests);
  const [role, setRole] = useState('requester');
  const [openAudit, setOpenAudit] = useState(null);
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ sku: startingInventory[0].sku, qty: '1', amount: '' });
  const stockBySku = useMemo(() => Object.fromEntries(inventory.map(item => [item.sku, item])), [inventory]);
  const canReview = ['approver', 'admin'].includes(role);
  const canIssue = ['purchasing', 'admin'].includes(role);
  const openCount = requests.filter(request => request.status === 'SUBMITTED').length;

  const addAudit = (request, toState, note = '') => ({
    actor: people[role].actor,
    from_state: request.status,
    to_state: toState,
    note,
  });

  const submitRequest = event => {
    event.preventDefault();
    const item = stockBySku[form.sku];
    if (!item || !Number(form.qty) || !Number(form.amount)) return;
    const id = `DEMO-${1043 + requests.length - 2}`;
    const request = {
      id, requester: people[role].actor, item: item.item, sku: item.sku,
      qty: Number(form.qty), amount: Number(form.amount), status: 'SUBMITTED', created_at: 'Just now',
      audit: [{ actor: people[role].actor, from_state: null, to_state: 'SUBMITTED', note: 'Sample request submitted' }],
    };
    setRequests(current => [request, ...current]);
    setNotice(`${id} added to this demo.`);
    setForm(current => ({ ...current, qty: '1', amount: '' }));
  };

  const transition = (id, nextState) => {
    const current = requests.find(request => request.id === id);
    if (!current) return;
    if (nextState === 'FULFILLED') {
      setInventory(items => items.map(item => item.sku === current.sku ? { ...item, stock_qty: item.stock_qty + current.qty } : item));
    }
    setRequests(items => items.map(request => request.id === id
      ? { ...request, status: nextState, audit: [...request.audit, addAudit(request, nextState, nextState === 'REJECTED' ? 'Rejected in demo' : '')] }
      : request));
    setNotice(`${id} moved to ${stateLabel(nextState)}. This change is only in the demo.`);
  };

  const reset = () => {
    setInventory(startingInventory);
    setRequests(startingRequests);
    setRole('requester');
    setOpenAudit(null);
    setNotice('Demo reset to its sample data.');
    setForm({ sku: startingInventory[0].sku, qty: '1', amount: '' });
  };

  return <section className="workflow-page workflow-demo">
    <div className="workflow-demo-banner"><div className="workflow-demo-label"><Sparkles size={15}/><span>INTERACTIVE DEMO</span></div><p>Try the workflow with sample data. Changes stay in this page, reset on refresh, and never reach production.</p><button onClick={onExit}>Go to secure workflow <ArrowRight size={13}/></button></div>
    <div className="workflow-heading"><div><div className="overline">PURCHASING · SAMPLE SPACE</div><h1>Try the workflow.</h1><p>Submit a request, review it, then receive approved stock.</p></div><button className="workflow-refresh" onClick={reset}><RotateCcw size={13}/> Reset demo</button></div>
    <div className="workflow-demo-role"><label htmlFor="demo-role"><span>ACT AS</span><select id="demo-role" value={role} onChange={event => setRole(event.target.value)}>{Object.keys(people).map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select></label><p><ShieldCheck size={14}/>{people[role].description}</p></div>
    {notice&&<div className="workflow-success" role="status"><BadgeCheck size={14}/>{notice}</div>}
    <div className="workflow-kpis"><div><span>AWAITING REVIEW</span><b>{openCount}</b></div><div><span>REQUESTS IN THIS DEMO</span><b>{requests.length}</b></div><div><span>INVENTORY SKUS</span><b>{inventory.length}</b></div></div>
    <div className="workflow-columns">
      <section className="workflow-card"><div className="workflow-card-heading"><div><span className="overline">SAMPLE DATA</span><h2>Purchase requests</h2></div><span className="workflow-count">{requests.length} total</span></div>
        {role === 'requester' && <form className="workflow-form" onSubmit={submitRequest}><label>Item<select value={form.sku} onChange={event => setForm({ ...form, sku: event.target.value })}>{inventory.map(item => <option key={item.sku} value={item.sku}>{item.item}</option>)}</select></label><label>Quantity<input type="number" min="1" step="1" value={form.qty} onChange={event => setForm({ ...form, qty: event.target.value })} required/></label><label>Total amount (USD)<input type="number" min="0.01" step="0.01" placeholder="0.00" value={form.amount} onChange={event => setForm({ ...form, amount: event.target.value })} required/></label><button className="workflow-submit" type="submit">Submit sample request</button></form>}
        <div className="workflow-table-wrap"><table className="workflow-table"><thead><tr><th>REQUEST</th><th>ITEM</th><th>QTY</th><th>AMOUNT</th><th>STATUS</th><th>REQUESTER</th><th>ACTIONS</th></tr></thead><tbody>
          {requests.map(request=><React.Fragment key={request.id}><tr><td><button className="audit-toggle" onClick={()=>setOpenAudit(openAudit===request.id?null:request.id)} aria-label={`Toggle audit log for ${request.id}`}>{openAudit===request.id?<ChevronDown size={13}/>:<ChevronRight size={13}/>}<code>{request.id}</code></button><small className="workflow-date">{request.created_at}</small></td><td><b>{request.item}</b><small>{request.sku}</small></td><td>{request.qty}</td><td>{money(request.amount)}</td><td><span className={`workflow-badge ${request.status.toLowerCase()}`}>{stateLabel(request.status)}</span></td><td>{request.requester}</td><td><div className="workflow-actions">{canReview&&request.status==='SUBMITTED'&&request.requester!==people[role].actor&&<><button onClick={()=>transition(request.id,'APPROVED')}>Approve</button><button className="reject" onClick={()=>transition(request.id,'REJECTED')}>Reject</button></>}{canIssue&&request.status==='APPROVED'&&<button onClick={()=>transition(request.id,'FULFILLED')}>Issue PO</button>}{request.status==='SUBMITTED'&&request.requester===people[role].actor&&<span className="workflow-muted">Your request</span>}</div></td></tr>{openAudit===request.id&&<tr className="workflow-audit-row"><td colSpan="7"><div className="workflow-audit"><b>Approval history · demo only</b>{request.audit.map((entry,index)=><div className="workflow-audit-entry" key={`${entry.to_state}-${index}`}><span>{entry.from_state||'START'} <ArrowRight size={11}/> {entry.to_state}</span><span>{entry.actor}</span><time>{entry.note||'—'}</time></div>)}</div></td></tr>}</React.Fragment>)}
        </tbody></table></div>
      </section>
      <section className="workflow-card workflow-stock"><div className="workflow-card-heading"><div><span className="overline">SAMPLE ON-HAND</span><h2>Current stock</h2></div><span className="workflow-count">{inventory.length} SKUs</span></div><div className="workflow-stock-list">{inventory.map(item=><div className="workflow-stock-item" key={item.sku}><div><b>{item.item}</b><small>{item.sku}</small></div><strong>{item.stock_qty}<small>units</small></strong></div>)}</div><p className="workflow-stock-note">Issue a PO as Purchasing to see the sample stock increase.</p></section>
    </div>
    <p className="workflow-demo-footnote">No sign-in needed. No production requests or inventory are changed.</p>
  </section>;
}
