// routes/presign.js
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { presignPutInput, presignGet } = require('../services/s3');
const { createFileItem, getByFileId } = require('../repos/files-repo');
const { get: getJob } = require('../repos/jobs-repo'); // <-- FIXED

const router = express.Router();
router.use(requireAuth()); // invoke the middleware

// router.use((req, res, next) => {
//   req.user = { email: 'piyushnitin.warule@connect.qut.edu.au' };
//   next();
// });

// 1) Issue a pre-signed PUT URL to inputs/{fileId}
router.post('/v1/uploads/url', async (req, res) => {
  try {
    const { fileId, contentType } = req.body || {};
    if (!fileId || !contentType) {
      return res.status(400).json({ error: 'fileId, contentType required' });
    }
    const signed = await presignPutInput({ fileId, contentType, expiresIn: 3600 }); // 1h
    res.json({ ok: true, ...signed });
  } catch (e) {
    res.status(400).json({ error: e.name, message: e.message });
  }
});

// 2) After client uploads, record in DynamoDB
router.post('/v1/files/complete', async (req, res) => {
  try {
    const { fileId, originalName, contentType, sizeBytes } = req.body || {};
    const numericSize = Number(sizeBytes);
    const sizeOk = Number.isFinite(numericSize) && numericSize >= 0;
    if (!fileId || !originalName || !contentType || !sizeOk) {
      return res.status(400).json({
        error: 'fileId, originalName, contentType, sizeBytes required (sizeBytes can be 0)',
      });
    }

    const s3Key = `inputs/${fileId}`;
    await createFileItem({
      username: req.user.email, // PK = your email
      fileId,
      originalName,
      s3Key,
      contentType,
      sizeBytes: numericSize,
    });

    res.status(201).json({ ok: true, file: { fileId, s3Key } });
  } catch (e) {
    res.status(400).json({ error: e.name, message: e.message });
  }
});

// 3) Get a pre-signed GET URL for the original
router.get('/v1/files/:id/downloadUrl', async (req, res) => {
  try {
    const item = await getByFileId({ username: req.user.email, fileId: req.params.id });
    if (!item) return res.status(404).json({ error: 'Not found' });

    const { url, expiresIn } = await presignGet({
      bucket: process.env.BUCKET_INPUT,
      key: item.s3Key,
      responseContentType: item.contentType,
      expiresIn: 3600,
    });

    res.json({ ok: true, url, expiresIn });
  } catch (e) {
    res.status(400).json({ error: e.name, message: e.message });
  }
});

// 4) Get a pre-signed GET URL for a completed job's output
router.get('/v1/jobs/:id/downloadUrl', async (req, res) => {
  try {
    const job = await getJob({ username: req.user.email, jobId: req.params.id }); // <-- FIXED
    if (!job) return res.status(404).json({ error: 'Not found' });
    if (job.status !== 'completed' || !job.outputKey) {
      return res.status(409).json({ error: 'Not ready' });
    }

    const { url, expiresIn } = await presignGet({
      bucket: process.env.BUCKET_OUTPUT,
      key: job.outputKey, // e.g., outputs/<jobId>.mp4
      expiresIn: 3600,
    });

    res.json({ ok: true, url, expiresIn });
  } catch (e) {
    res.status(400).json({ error: e.name, message: e.message });
  }
});

module.exports = router;
