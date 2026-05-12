// scripts/worker.js
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const { pipeline } = require('stream');
const { spawn } = require('child_process');
const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
} = require('@aws-sdk/client-s3');
const {
  SQSClient,
  ReceiveMessageCommand,
  DeleteMessageCommand,
} = require('@aws-sdk/client-sqs');
const Jobs = require('../repos/jobs-repo'); // uses: get, setRunning, setCompleted, setFailed

const pipe = promisify(pipeline);

const REGION = process.env.AWS_REGION || 'ap-southeast-2';
const BUCKET_INPUT = process.env.BUCKET_INPUT;
const BUCKET_OUTPUT = process.env.BUCKET_OUTPUT;
const QUEUE_URL = process.env.SQS_QUEUE_URL;

if (!BUCKET_INPUT || !BUCKET_OUTPUT || !QUEUE_URL) {
  console.error('Missing required environment variables (BUCKET_INPUT, BUCKET_OUTPUT, SQS_QUEUE_URL).');
  process.exit(1);
}

const s3 = new S3Client({ region: REGION });
const sqs = new SQSClient({ region: REGION });

// ------------------------
// Helper Functions
// ------------------------
async function downloadToFile(bucket, key, destPath) {
  const resp = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
  await pipe(resp.Body, fs.createWriteStream(destPath));
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'inherit', 'inherit'] });
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`))));
  });
}

async function uploadFile(bucket, key, srcPath, contentType) {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: fs.createReadStream(srcPath),
      ContentType: contentType,
      ServerSideEncryption: 'AES256',
    })
  );
}

// ------------------------
// Core Job Processor
// ------------------------
async function processJob(jobMessage) {
  const job = JSON.parse(jobMessage.Body);
  const { email: username, jobId, fileId, params } = job;

  console.log(`\n🎬 Starting job ${jobId} for ${username}`);

  const inputKey = `inputs/${fileId}`;
  const outKey = `outputs/${jobId}.mp4`;
  const inPath = path.join('/tmp', `in-${jobId}`);
  const outPath = path.join('/tmp', `out-${jobId}.mp4`);

  try {
    await Jobs.setRunning({ username, jobId });
    console.log('Status -> running');

    console.log('Downloading input:', `s3://${BUCKET_INPUT}/${inputKey}`);
    await downloadToFile(BUCKET_INPUT, inputKey, inPath);

    const codec = (params?.codec || 'h265').toLowerCase() === 'h265' ? 'libx265' : 'libx264';
    const crf = String(params?.crf ?? 24);
    const preset = String(params?.preset || 'medium');
    const ffArgs = [
      '-y', '-i', inPath,
      '-c:v', codec, '-preset', preset, '-crf', crf,
      '-c:a', 'aac', outPath,
    ];

    console.log('Running ffmpeg:', ffArgs.join(' '));
    await runFfmpeg(ffArgs);

    console.log('Uploading output ->', `s3://${BUCKET_OUTPUT}/${outKey}`);
    await uploadFile(BUCKET_OUTPUT, outKey, outPath, 'video/mp4');

    await Jobs.setCompleted({ username, jobId, outputKey: outKey });
    console.log(`✅ Job ${jobId} completed successfully!`);
    return true; // success
  } catch (err) {
    console.error(`❌ Job ${jobId} failed:`, err.message);
    await Jobs.setFailed({ username, jobId, error: err.message });
    return false; // failure
  } finally {
    try { fs.unlinkSync(inPath); } catch {}
    try { fs.unlinkSync(outPath); } catch {}
  }
}

// ------------------------
// SQS Polling Loop (DLQ-safe)
// ------------------------
async function pollQueue() {
  console.log('[Worker] Listening for SQS messages on:', QUEUE_URL);

  while (true) {
    try {
      const data = await sqs.send(
        new ReceiveMessageCommand({
          QueueUrl: QUEUE_URL,
          MaxNumberOfMessages: 1,
          WaitTimeSeconds: 10,
        })
      );

      if (data.Messages && data.Messages.length > 0) {
        for (const msg of data.Messages) {
          const success = await processJob(msg);

          if (success) {
            console.log('🗑️ Deleting successful message:', msg.MessageId);
            await sqs.send(
              new DeleteMessageCommand({
                QueueUrl: QUEUE_URL,
                ReceiptHandle: msg.ReceiptHandle,
              })
            );
          } else {
            console.warn('⚠️ Job failed — message NOT deleted (SQS will retry or DLQ it)');
          }
        }
      }
    } catch (err) {
      console.error('[Worker ERROR]', err.message);
      await new Promise((r) => setTimeout(r, 5000)); // backoff on error
    }
  }
}

pollQueue().catch((err) => {
  console.error('Fatal Error:', err);
  process.exit(1);
});
