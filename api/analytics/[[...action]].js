const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');
const { renewalPrediction } = require('../../lib/prediction');

function validDate(v){ return /^\d{4}-\d{2}-\d{2}$/.test(String(v||'')); }
function clamp(n,min,max){ return Math.max(min, Math.min(max,n)); }

async function dashboard(req,res){
  const months=clamp(Number(req.query.months)||6,3,24);
  const referenceDate=validDate(req.query.date)?String(req.query.date):new Date().toISOString().slice(0,10);
  const monthRows=await sql`
    WITH ref AS (SELECT ${referenceDate}::date AS d), months AS (
      SELECT date_trunc('month',(SELECT d FROM ref)) - (n || ' months')::interval AS month_start
      FROM generate_series(${months-1},0,-1) AS n
    )
    SELECT to_char(months.month_start,'YYYY-MM') AS month,
      COALESCE((SELECT SUM(amount_paid) FROM payments WHERE voided=false AND payment_date>=months.month_start AND payment_date<months.month_start+'1 month'::interval),0) AS revenue,
      COALESCE((SELECT COUNT(*) FROM members WHERE registration_date>=months.month_start::date AND registration_date<(months.month_start+'1 month'::interval)::date),0) AS registrations
    FROM months ORDER BY months.month_start`;
  const today=(await sql`SELECT
    (SELECT COUNT(*) FROM members WHERE archived=false AND registration_date=${referenceDate}) AS registrations_today,
    (SELECT COALESCE(SUM(amount_paid),0) FROM payments WHERE voided=false AND payment_date=${referenceDate}) AS collections_today`)[0];
  const active=(await sql`SELECT COUNT(*) AS n FROM members WHERE archived=false`)[0].n;
  const expiring=(await sql`SELECT COUNT(*) AS n FROM members WHERE archived=false AND manual_status='' AND membership_end_date BETWEEN ${referenceDate}::date AND ${referenceDate}::date + (SELECT expiring_soon_days FROM app_settings WHERE id=true)`)[0].n;
  const pending=(await sql`SELECT COALESCE(SUM(GREATEST(0,p.balance)),0) AS total, COUNT(DISTINCT p.member_id) AS members FROM payments p WHERE p.voided=false`)[0];
  return res.status(200).json({
    reference_date:referenceDate,
    months:monthRows.map(r=>({...r,revenue:Number(r.revenue),registrations:Number(r.registrations)})),
    today:{registrations_today:Number(today.registrations_today),collections_today:Number(today.collections_today)},
    active:Number(active),expiring:Number(expiring),
    pending:{total:Number(pending.total),members:Number(pending.members)}
  });
}

async function finance(req,res){
  const rows=await sql`SELECT payment_year AS year,payment_month AS month,
    COUNT(*) FILTER (WHERE voided=false) AS transactions,
    COALESCE(SUM(amount_paid) FILTER (WHERE voided=false),0) AS collected,
    COALESCE(SUM(fee_amount) FILTER (WHERE voided=false),0) AS billed,
    COALESCE(SUM(balance) FILTER (WHERE voided=false),0) AS recorded_balance
    FROM payments GROUP BY payment_year,payment_month ORDER BY payment_year DESC,payment_month DESC LIMIT 24`;
  const modes=await sql`SELECT payment_mode,COUNT(*) FILTER (WHERE voided=false) AS transactions,COALESCE(SUM(amount_paid) FILTER (WHERE voided=false),0) AS collected FROM payments GROUP BY payment_mode ORDER BY collected DESC`;
  const plans=await sql`SELECT COALESCE(membership_plan,'Unknown') AS plan,COUNT(*) FILTER (WHERE voided=false) AS transactions,COALESCE(SUM(amount_paid) FILTER (WHERE voided=false),0) AS collected FROM payments GROUP BY membership_plan ORDER BY collected DESC`;
  const totals=(await sql`SELECT COUNT(*) FILTER (WHERE voided=false) AS transactions, COALESCE(SUM(amount_paid) FILTER (WHERE voided=false),0) AS collected, COALESCE(SUM(fee_amount) FILTER (WHERE voided=false),0) AS billed FROM payments`)[0];
  return res.status(200).json({totals:{transactions:Number(totals.transactions),collected:Number(totals.collected),billed:Number(totals.billed)},months:rows.map(r=>({...r,year:Number(r.year),month:Number(r.month),transactions:Number(r.transactions),collected:Number(r.collected),billed:Number(r.billed),recorded_balance:Number(r.recorded_balance)})),modes:modes.map(r=>({...r,transactions:Number(r.transactions),collected:Number(r.collected)})),plans:plans.map(r=>({...r,transactions:Number(r.transactions),collected:Number(r.collected)}))});
}

async function member(req,res){
  const memberId=String(req.query.member_id||'').trim();
  if(!memberId) return res.status(400).json({error:'member_id is required.'});
  const m=(await sql`SELECT id,member_id,full_name,membership_end_date,registration_date FROM members WHERE member_id=${memberId} LIMIT 1`)[0];
  if(!m) return res.status(404).json({error:'Member not found.'});
  const referenceDate=validDate(req.query.today)?String(req.query.today):new Date().toISOString().slice(0,10);
  const stats=(await sql`SELECT
      (SELECT COUNT(*) FROM payments WHERE member_id=${m.id} AND voided=false) AS payments,
      (SELECT COUNT(*) FROM payments WHERE member_id=${m.id} AND voided=false AND payment_id <> (SELECT payment_id FROM payments WHERE member_id=${m.id} AND voided=false ORDER BY payment_date ASC, id ASC LIMIT 1)) AS renewals,
      (SELECT COALESCE(SUM(GREATEST(0,balance)),0) FROM payments WHERE member_id=${m.id} AND voided=false) AS outstanding,
      (SELECT MAX(payment_date) FROM payments WHERE member_id=${m.id} AND voided=false) AS last_payment`)[0];
  const payments=Number(stats.payments), renewals=Number(stats.renewals), outstanding=Number(stats.outstanding);
  const lastPayment=stats.last_payment ? String(stats.last_payment).slice(0,10) : null;
  const daysSincePayment=lastPayment ? Math.max(0,Math.round((new Date(referenceDate+'T00:00:00Z')-new Date(lastPayment+'T00:00:00Z'))/86400000)) : 999;
  const expired=m.membership_end_date && String(m.membership_end_date).slice(0,10)<referenceDate;
  const prediction=renewalPrediction({renewalCount:renewals,outstanding,payments,daysSincePayment,expired});
  return res.status(200).json({
    member_id:m.member_id,full_name:m.full_name,payment_count:payments,renewal_count:renewals,
    outstanding,last_payment:stats.last_payment,prediction
  });
}

async function forecast(req,res){
  const rows=await sql`SELECT payment_year AS year,payment_month AS month,COALESCE(SUM(amount_paid),0) AS revenue
    FROM payments WHERE voided=false GROUP BY payment_year,payment_month ORDER BY payment_year DESC,payment_month DESC LIMIT 12`;
  const ordered=rows.reverse().map(r=>Number(r.revenue));
  if(!ordered.length) return res.status(200).json({forecast:0,method:'No historical data'});
  const weights=ordered.map((_,i)=>i+1); const denom=weights.reduce((a,b)=>a+b,0);
  const forecast=Math.round(ordered.reduce((s,v,i)=>s+v*weights[i],0)/denom);
  return res.status(200).json({forecast,history:ordered,method:'Weighted moving average of up to 12 completed/current months'});
}

module.exports=withAuth(async(req,res)=>{
  try{
    const path=(req.url||'').split('?')[0];
    const action=path.split('/').filter(Boolean)[2];
    if(action==='dashboard') return dashboard(req,res);
    if(action==='finance') return finance(req,res);
    if(action==='member') return member(req,res);
    if(action==='forecast') return forecast(req,res);
    return res.status(404).json({error:'Not found.'});
  }catch(e){ console.error('analytics API failed:',e); return res.status(500).json({error:'Analytics request failed: '+(e.message||'server error')}); }
});
