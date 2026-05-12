// services/s3.js
const { S3Client, PutObjectCommand, GetObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

const REGION = process.env.AWS_REGION || "ap-southeast-2";
const BUCKET_INPUT  = process.env.BUCKET_INPUT;   // n11838817-a2-inputs
const BUCKET_OUTPUT = process.env.BUCKET_OUTPUT;  // n11838817-a2-outputs

const s3 = new S3Client({ region: REGION });

// Pre-signed PUT to inputs/{fileId}
async function presignPutInput({ fileId, contentType, expiresIn = 3600 }) {
  const Key = `inputs/${fileId}`;
  const cmd = new PutObjectCommand({
    Bucket: BUCKET_INPUT,
    Key,
    ContentType: contentType,
    ServerSideEncryption: "AES256",
  });
  const url = await getSignedUrl(s3, cmd, { expiresIn });
  return { url, bucket: BUCKET_INPUT, key: Key, expiresIn };
}

// Pre-signed GET for any bucket/key
async function presignGet({ bucket, key, responseContentType, expiresIn = 3600 }) {
  const cmd = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    ...(responseContentType ? { ResponseContentType: responseContentType } : {}),
  });
  const url = await getSignedUrl(s3, cmd, { expiresIn });
  return { url, expiresIn };
}

module.exports = { presignPutInput, presignGet };
