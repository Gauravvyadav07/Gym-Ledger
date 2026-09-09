function clamp(n,min,max){ return Math.max(min, Math.min(max,n)); }

/**
 * Explainable renewal-likelihood score based only on membership/payment signals.
 * This is a transparent heuristic, not a trained ML model.
 */
function renewalPrediction(stats){
  let score=50;
  const renewalCount=Number(stats.renewalCount)||0;
  const payments=Number(stats.payments)||0;
  const outstanding=Math.max(0,Number(stats.outstanding)||0);
  const daysSincePayment=Number.isFinite(Number(stats.daysSincePayment))?Number(stats.daysSincePayment):999;
  if(renewalCount>=3) score+=20;
  else if(renewalCount>=1) score+=10;
  else if(payments===0) score-=10;
  if(outstanding<=0) score+=15;
  else if(outstanding>0) score-=15;
  if(daysSincePayment<=30) score+=10;
  else if(daysSincePayment<=60) score+=4;
  else if(daysSincePayment>120) score-=12;
  if(stats.expired) score-=12;
  score=clamp(Math.round(score),1,99);
  return {
    score,
    band:score>=75?'High likelihood':score>=50?'Moderate likelihood':'At risk',
    method:'Explainable membership/payment score',
    factors:{renewals:renewalCount,payments,outstanding,days_since_payment:daysSincePayment,expired:!!stats.expired}
  };
}
module.exports={renewalPrediction};
