function clamp(n,min,max){ return Math.max(min, Math.min(max,n)); }

/**
 * Explainable renewal-likelihood score.
 * This is a transparent predictive heuristic, not a trained ML model.
 * Inputs are deliberately limited to operational signals available in Gym Ledger.
 */
function renewalPrediction(stats){
  let score=50;
  const attendanceRate=Number(stats.attendanceRate)||0;
  const renewalCount=Number(stats.renewalCount)||0;
  const outstanding=Math.max(0,Number(stats.outstanding)||0);
  const daysSinceVisit=Number.isFinite(Number(stats.daysSinceVisit))?Number(stats.daysSinceVisit):999;
  if(attendanceRate>=0.75) score+=18;
  else if(attendanceRate>=0.5) score+=8;
  else if(attendanceRate<0.25) score-=15;
  if(renewalCount>=3) score+=15;
  else if(renewalCount>=1) score+=8;
  if(outstanding<=0) score+=10;
  else score-=12;
  if(daysSinceVisit<=7) score+=8;
  else if(daysSinceVisit>30) score-=18;
  else if(daysSinceVisit>14) score-=8;
  if(stats.expired) score-=12;
  score=clamp(Math.round(score),1,99);
  return {
    score,
    band:score>=75?'High likelihood':score>=50?'Moderate likelihood':'At risk',
    method:'Explainable behavioural score',
    factors:{attendance:attendanceRate,renewals:renewalCount,outstanding,days_since_visit:daysSinceVisit}
  };
}
module.exports={renewalPrediction};
