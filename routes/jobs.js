// routes/jobs.js
const express = require('express');
const path = require('path');
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');

const { requireAuth } = require('../middleware/auth');
const { requireGroup } = require('../middleware/groups');
const { getByFileId } = require('../repos/files-repo');
const {
  create: createJob,
  get: getJob,
  listMine: listJobsMine,
} = require('../repos/jobs-repo');

const router = express.Router();
router.use(requireAuth()); // auth on all routes

// Initialize SQS client
const sqs = new SQSClient({ region: process.env.AWS_REGION });
const QUEUE_URL = process.env.SQS_QUEUE_URL;

// Temporary fallback for testing 
// router.use((req, res, next) => {
//   req.user = { email: 'piyushnitin.warule@connect.qut.edu.au' };
//   next();
// });


// ============================================
// POST /jobs/:fileId/transcode
// → Create a job and queue it in SQS
// ============================================
router.post('/:fileId/transcode', async (req, res) => {
  try {
    const f = await getByFileId({
      username: req.user.email,
      fileId: req.params.fileId,
    });
    if (!f) return res.status(404).json({ error: 'File not found' });

    // Default job parameters
    const params = {
      codec: String(req.body?.codec || 'h265').toLowerCase(),
      crf: Number.isFinite(+req.body?.crf) ? +req.body.crf : 24,
      preset: String(req.body?.preset || 'medium'),
    };

    // Persist job in DynamoDB
    const job = await createJob({
      username: req.user.email,
      fileId: f.fileId,
      params,
    });

    if (!job || !job.jobId)
      return res.status(500).json({ error: 'Job creation failed' });

    // Send job message to SQS
    const message = {
      email: req.user.email,
      jobId: job.jobId,
      fileId: f.fileId,
      params,
    };

    await sqs.send(
      new SendMessageCommand({
        QueueUrl: QUEUE_URL,
        MessageBody: JSON.stringify(message),
      })
    );

    console.log('[SQS] Queued job:', message);

    // Respond with 202 Accepted
    res.status(202).json({
      jobId: job.jobId,
      status: 'queued',
      sqsQueue: QUEUE_URL,
    });
  } catch (e) {
    console.error('[SQS ERROR]', e);
    res.status(400).json({ error: e.name, message: e.message });
  }
});

// ============================================
// List my jobs (?status=&limit=&cursor=)
// ===========================================
router.get('/', async (req, res) => {
  try {
    const { status, limit = 10, cursor } = req.query;
    const out = await listJobsMine({
      username: req.user.email,
      status: status || undefined,
      limit: Number(limit),
      cursor: cursor || undefined,
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.name, message: e.message });
  }
});

// ============================================
// Get a single job
// ===================================
router.get('/:jobId', async (req, res) => {
  try {
    const j = await getJob({ username: req.user.email, jobId: req.params.jobId });
    if (!j) return res.status(404).json({ error: 'Not found' });
    res.json(j);
  } catch (e) {
    res.status(400).json({ error: e.name, message: e.message });
  }
});

// =======================================
// Server-Sent Events: job status live updates
// ============================================
router.get('/:jobId/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.write('retry: 3000\n\n');
  res.flushHeaders?.();

  const username = req.user.email;
  const jobId = req.params.jobId;
  let lastStatus = null;
  let closed = false;

  const write = (event, obj) => {
    if (closed) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(obj || {})}\n\n`);
  };

  const tick = async () => {
    try {
      const j = await getJob({ username, jobId });
      if (!j) {
        write('gone', {});
        return cleanup();
      }
      const payload = {
        status: j.status,
        outputKey: j.outputKey,
        finishedAt: j.finishedAt,
      };
      if (j.status !== lastStatus) {
        lastStatus = j.status;
        write('status', payload);
      }
    } catch (e) {
      write('error', { message: e.message });
    }
  };

  const heartbeat = () => write('ping', {});
  const iv = setInterval(tick, 1000);
  const hb = setInterval(heartbeat, 15000);
  tick();

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(iv);
    clearInterval(hb);
    try {
      res.end();
    } catch {}
  };

  req.on('close', cleanup);
});

module.exports = router;
