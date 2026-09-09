const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');
const { renewalPrediction } = require('../../lib/prediction');

function validDate(v){ return /^\d{4}-\d{2}-\d{2}$/.test(String(v||'')); }
function clamp(n,min,max){ return Math.max(min, Math.min(max,n)); }
function daysBetween(a,b){ return Math.round((new Date(String(b).slice(0,10)+'T00:00:00Z')-new Date(String(a).slice(0,10)+'T00:00:00Z'))/86400000); }

async function attendance(req,res){
  if(req.method==='GET'){
    const date = validDate(req.query.date) ? req.query.date : new Date().toISOString().slice(0,10);
    const memberId = req.query.member_id ? String(req.query.member_id) : null;
    let rows;
    if(memberId){
      rows = await sql`SELECT a.*, m.member_id AS member_code, m.full_name, m.mobile, m.photo_url
        FROM attendance a JOIN members m ON m.id=a.member_id
        WHERE m.member_id=${memberId} ORDER BY a.attendance_date DESC LIMIT 500`;
    } else {
      rows = await sql`SELECT a.*, m.member_id AS member_code, m.full_name, m.mobile, m.photo_url
        FROM attendance a JOIN members m ON m.id=a.member_id
        WHERE a.attendance_date=${date} ORDER BY a.check_in NULLS LAST, m.full_name ASC`;
    }
    return res.status(200).json(rows);
  }
  if(req.method==='POST'){
    const d=req.body||{};
    const memberCode=String(d.member_id||'').trim();
    const date=String(d.attendance_date||'');
    if(!memberCode || !validDate(date)) return res.status(400).json({error:'Valid member_id and attendance_date are required.'});
    const member=(await sql`SELECT id, member_id, full_name FROM members WHERE member_id=${memberCode} LIMIT 1`)[0];
    if(!member) return res.status(404).json({error:'Member not found.'});
    const action=d.action || 'check_in';
    if(!['check_in','check_out','remove'].includes(action)) return res.status(400).json({error:'Invalid attendance action.'});
    if(action==='remove'){
      await sql`DELETE FROM attendance WHERE member_id=${member.id} AND attendance_date=${date}`;
      try { await logAction(req.adminId,'attendance_removed','attendance',memberCode,{date},req); } catch (auditErr) { console.error('attendance audit failed:', auditErr); }
      return res.status(200).json({ok:true,removed:true});
    }
    const existing=(await sql`SELECT * FROM attendance WHERE member_id=${member.id} AND attendance_date=${date} LIMIT 1`)[0];
    if(action==='check_in'){
      const method=String(d.method||'manual').slice(0,30);
      const row=existing
        ? (await sql`UPDATE attendance SET check_in=COALESCE(check_in, now()), status='present', method=${method}, updated_at=now()
            WHERE id=${existing.id} RETURNING *`)[0]
        : (await sql`INSERT INTO attendance(member_id,attendance_date,check_in,status,method,notes)
            VALUES(${member.id},${date},now(),'present',${method},${String(d.notes||'').slice(0,500)}) RETURNING *`)[0];
      try { await logAction(req.adminId,'attendance_check_in','attendance',memberCode,{date,method},req); } catch (auditErr) { console.error('attendance audit failed:', auditErr); }
      return res.status(200).json(row);
    }
    if(!existing) return res.status(409).json({error:'Member has not checked in for this date.'});
    if(!existing.check_in) return res.status(409).json({error:'Member has not checked in for this date.'});
    const row=(await sql`UPDATE attendance SET check_out=COALESCE(check_out, now()), updated_at=now() WHERE id=${existing.id} RETURNING *`)[0];
    try { await logAction(req.adminId,'attendance_check_out','attendance',memberCode,{date},req); } catch (auditErr) { console.error('attendance audit failed:', auditErr); }
    return res.status(200).json(row);
  }
  return res.status(405).json({error:'Method not allowed'});
}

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
      COALESCE((SELECT COUNT(*) FROM members WHERE registration_date>=months.month_start::date AND registration_date<(months.month_start+'1 month'::interval)::date),0) AS registrations,
      COALESCE((SELECT COUNT(*) FROM attendance WHERE attendance_date>=months.month_start::date AND attendance_date<(months.month_start+'1 month'::interval)::date),0) AS visits
    FROM months ORDER BY months.month_start`;
  const today=(await sql`SELECT
    (SELECT COUNT(*) FROM attendance WHERE attendance_date=${referenceDate}) AS attendance_today,
    (SELECT COUNT(*) FROM members WHERE archived=false AND registration_date=${referenceDate}) AS registrations_today,
    (SELECT COALESCE(SUM(amount_paid),0) FROM payments WHERE voided=false AND payment_date=${referenceDate}) AS collections_today`)[0];
  const active=(await sql`SELECT COUNT(*) AS n FROM members WHERE archived=false`)[0].n;
  const expiring=(await sql`SELECT COUNT(*) AS n FROM members WHERE archived=false AND manual_status='' AND membership_end_date BETWEEN ${referenceDate}::date AND ${referenceDate}::date + (SELECT expiring_soon_days FROM app_settings WHERE id=true)`)[0].n;
  const pending=(await sql`SELECT COALESCE(SUM(GREATEST(0,p.balance)),0) AS total, COUNT(DISTINCT p.member_id) AS members FROM payments p WHERE p.voided=false`)[0];
  return res.status(200).json({reference_date:referenceDate,months:monthRows.map(r=>({...r,revenue:Number(r.revenue),registrations:Number(r.registrations),visits:Number(r.visits)})),today:{attendance_today:Number(today.attendance_today),registrations_today:Number(today.registrations_today),collections_today:Number(today.collections_today)},active:Number(active),expiring:Number(expiring),pending:{total:Number(pending.total),members:Number(pending.members)}});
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

function predictionFor(stats){ return renewalPrediction(stats); }

async function member(req,res){
  const memberId=String(req.query.member_id||'').trim();
  if(!memberId) return res.status(400).json({error:'member_id is required.'});
  const m=(await sql`SELECT id,member_id,full_name,membership_end_date FROM members WHERE member_id=${memberId} LIMIT 1`)[0];
  if(!m) return res.status(404).json({error:'Member not found.'});
  const referenceDate=validDate(req.query.today)?String(req.query.today):new Date().toISOString().slice(0,10);
  const stats=(await sql`SELECT
      (SELECT COUNT(*) FROM attendance WHERE member_id=${m.id} AND attendance_date >= ${referenceDate}::date - interval '30 days') AS visits30,
      (SELECT COUNT(*) FROM attendance WHERE member_id=${m.id} AND attendance_date >= ${referenceDate}::date - interval '30 days' AND status='present') AS present30,
      (SELECT COUNT(*) FROM payments WHERE member_id=${m.id} AND voided=false) AS payments,
      GREATEST(0, (SELECT COUNT(*) FROM payments WHERE member_id=${m.id} AND voided=false) - 1) AS renewals,
      COALESCE((SELECT SUM(balance) FROM payments WHERE member_id=${m.id} AND voided=false),0) AS outstanding,
      (SELECT MAX(attendance_date) FROM attendance WHERE member_id=${m.id}) AS last_visit`)[0];
  const visits30=Number(stats.visits30), present30=Number(stats.present30);
  const attendanceRate=present30/30;
  const daysSinceVisit=stats.last_visit ? daysBetween(String(stats.last_visit).slice(0,10), referenceDate) : 999;
  const out=Number(stats.outstanding);
  const prediction=predictionFor({attendanceRate,renewalCount:Number(stats.renewals),outstanding:out,daysSinceVisit,expired:m.membership_end_date && String(m.membership_end_date).slice(0,10)<referenceDate});
  const recentAttendance=await sql`SELECT attendance_date,check_in,check_out,method FROM attendance WHERE member_id=${m.id} ORDER BY attendance_date DESC LIMIT 10`;
  return res.status(200).json({member_id:m.member_id,full_name:m.full_name,visits_30_days:visits30,attendance_rate:attendanceRate,renewal_count:Number(stats.renewals),outstanding:out,last_visit:stats.last_visit,recent_attendance:recentAttendance,prediction});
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
    if(action==='attendance') return attendance(req,res);
    if(action==='dashboard') return dashboard(req,res);
    if(action==='finance') return finance(req,res);
    if(action==='member') return member(req,res);
    if(action==='forecast') return forecast(req,res);
    return res.status(404).json({error:'Not found.'});
  }catch(e){ console.error('analytics API failed:',e); return res.status(500).json({error:'Analytics request failed: '+(e.message||'server error')}); }
});
