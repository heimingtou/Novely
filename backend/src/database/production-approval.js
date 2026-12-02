import {createHash} from 'node:crypto';
import {PRODUCTION_TARGET} from '../config/production.js';

const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const sha=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
export const OWNER_REVIEW_LIMITATIONS=Object.freeze([
  'CLI_OPERATOR_PROVENANCE_UNVERIFIED',
  'HISTORICAL_PROVENANCE_LIMITATIONS',
  'CAPACITY_MEMORY_LIMITED_PILOT_ONLY',
]);
export const OWNER_REVIEW_SCOPES=Object.freeze([
  'production-baseline','platform-trust','sql-access-recovery','limited-pilot',
]);

// Owner review is a different authority, never an independent attestation.
// The receipt records an actual user decision; code cannot obtain that decision
// from an environment flag, an observed database hash or a status string alone.
export function isApprovedProductionReview(review){
  if(!review||!hash(review.receiptSha256)||!sha(review.sourceGitSha))return false;
  if(review.status==='APPROVED_INDEPENDENT_REVIEW'){
    return typeof review.reviewer==='string'&&Boolean(review.reviewer.trim());
  }
  return review.status==='APPROVED_OWNER_REVIEW'
    &&review.authority==='project-owner'&&review.independentReview===false
    &&review.reviewer===null&&review.projectRef===PRODUCTION_TARGET.projectRef
    &&review.provenance?.kind==='authorized-user-in-session'
    &&typeof review.provenance.recordedAt==='string'
    &&/^\d{4}-\d{2}-\d{2}T.*Z$/.test(review.provenance.recordedAt)
    &&Number.isFinite(Date.parse(review.provenance.recordedAt))
    &&hash(review.provenance.authorizationSha256)&&hash(review.candidateBindingSha256)
    &&Array.isArray(review.acceptedLimitations)
    &&OWNER_REVIEW_LIMITATIONS.every(value=>review.acceptedLimitations.includes(value))
    &&Array.isArray(review.scopes)&&OWNER_REVIEW_SCOPES.every(value=>review.scopes.includes(value));
}

// Excludes approval fields to avoid self-referential receipt hashes. Binds the
// independently derived technical candidate and the explicit two-session pilot.
export function productionApprovalBinding(plan){
  return createHash('sha256').update(JSON.stringify({target:plan.target,
    schemaHashes:plan.schemaHashes,preservedSecuritySha256:plan.preservedSecuritySha256,
    platformIdentitySha256:plan.platformTrust?.identitySha256,
    platformEventTriggers:plan.platformEventTriggers,reviewedPublicFunctions:plan.reviewedPublicFunctions,
    sqlSha256:plan.sqlSha256,connectionBudget:plan.connectionBudget})).digest('hex');
}
