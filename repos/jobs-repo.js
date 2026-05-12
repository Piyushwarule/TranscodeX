// repos/jobs-repo.js
const { randomUUID } = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
} = require('@aws-sdk/lib-dynamodb');

const REGION = process.env.AWS_REGION || 'ap-southeast-2';
const TABLE_JOBS = process.env.TABLE_JOBS || 'n11838817-jobs';

const ddb = new DynamoDBClient({ region: REGION });
const doc = DynamoDBDocumentClient.from(ddb);

// Build sort key: JOB#<ISO>#<status>#<jobId>
function jobSK(iso, status, jobId) {
  return `JOB#${iso}#${status}#${jobId}`;
}

// Parse sort key back (best-effort)
function parseJobSK(sk) {
  // JOB#<ISO>#<status>#<jobId>
  const parts = String(sk || '').split('#');
  if (parts.length >= 4) {
    return { iso: parts[1], status: parts[2], jobId: parts.slice(3).join('#') };
  }
  return { iso: null, status: null, jobId: null };
}

/**
 * Create a new job in "queued" state.
 * Returns the created item.
 */
async function create({ username, fileId, params }) {
  const jobId = randomUUID();
  const startedAt = new Date().toISOString();
  const item = {
    'qut-username': username,
    'job_sort': jobSK(startedAt, 'queued', jobId),
    jobId,
    fileId,
    status: 'queued',
    params: params || {},
    owner: username,
    startedAt,
    finishedAt: null,
    outputKey: null,
    error: null,
  };
  await doc.send(new PutCommand({ TableName: TABLE_JOBS, Item: item }));
  return item;
}

/**
 * Get a job by jobId within the user's partition.
 */
async function get({ username, jobId }) {
  const q = await doc.send(new QueryCommand({
    TableName: TABLE_JOBS,
    KeyConditionExpression: '#pk = :u AND begins_with(#sk, :p)',
    ExpressionAttributeNames: { '#pk': 'qut-username', '#sk': 'job_sort' },
    ExpressionAttributeValues: { ':u': username, ':p': 'JOB#' },
    ScanIndexForward: false,
  }));
  return (q.Items || []).find(i => i.jobId === jobId) || null;
}

/**
 * List my jobs (optionally filter by status). Supports limit/offset paging.
 * Returns { total, items }.
 */
async function listMine({ username, status, limit = 10, offset = 0 }) {
  const q = await doc.send(new QueryCommand({
    TableName: TABLE_JOBS,
    KeyConditionExpression: '#pk = :u AND begins_with(#sk, :p)',
    ExpressionAttributeNames: { '#pk': 'qut-username', '#sk': 'job_sort' },
    ExpressionAttributeValues: { ':u': username, ':p': 'JOB#' },
    ScanIndexForward: false,
  }));
  let items = q.Items || [];
  if (status) items = items.filter(j => j.status === status);
  const total = items.length;
  items = items.slice(Number(offset), Number(offset) + Number(limit));
  return { total, items };
}

/**
 * Internal: change status (and possibly outputKey/error/finishedAt).
 * Because status is embedded in the sort key, we "rewrite" the item:
 *  - Put new item with updated job_sort (same startedAt)
 *  - Delete old item (old job_sort)
 * Done in a single TransactWrite for consistency.
 */
async function patchStatus({ username, jobId, nextStatus, outputKey, error, finishedAt }) {
  const current = await get({ username, jobId });
  if (!current) return null;

  const { iso: startedAtFromSK } = parseJobSK(current.job_sort);
  const startedAt = current.startedAt || startedAtFromSK || new Date().toISOString();

  const newItem = {
    ...current,
    'job_sort': jobSK(startedAt, nextStatus, jobId),
    status: nextStatus,
    outputKey: outputKey ?? current.outputKey,
    error: error ?? null,
    finishedAt: finishedAt ?? current.finishedAt,
  };

  await doc.send(new TransactWriteCommand({
    TransactItems: [
      {
        Put: {
          TableName: TABLE_JOBS,
          Item: newItem,
        },
      },
      {
        Delete: {
          TableName: TABLE_JOBS,
          Key: { 'qut-username': username, 'job_sort': current.job_sort },
        },
      },
    ],
  }));

  return newItem;
}

// Convenience wrappers
async function setRunning({ username, jobId }) {
  return patchStatus({ username, jobId, nextStatus: 'running' });
}
async function setCompleted({ username, jobId, outputKey }) {
  return patchStatus({
    username,
    jobId,
    nextStatus: 'completed',
    outputKey,
    finishedAt: new Date().toISOString(),
  });
}
async function setFailed({ username, jobId, error }) {
  return patchStatus({
    username,
    jobId,
    nextStatus: 'failed',
    error: String(error || 'failed'),
    finishedAt: new Date().toISOString(),
  });
}

module.exports = {
  create,
  get,
  listMine,
  setRunning,
  setCompleted,
  setFailed,
};
