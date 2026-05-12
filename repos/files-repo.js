// repos/files-repo.js
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, PutCommand, QueryCommand } = require("@aws-sdk/lib-dynamodb");

const REGION = process.env.AWS_REGION || "ap-southeast-2";
const TABLE_FILES = process.env.TABLE_FILES || "n11838817-files";

const ddb = new DynamoDBClient({ region: REGION });
const doc = DynamoDBDocumentClient.from(ddb);

// Create/record a file after successful PUT to S3
async function createFileItem({ username, fileId, originalName, s3Key, contentType, sizeBytes }) {
  const createdAt = new Date().toISOString();
  const item = {
    "qut-username": username,
    "file_sort": `FILE#${createdAt}#${fileId}`,
    fileId,
    owner: username,
    originalName,
    s3Key,
    contentType,
    sizeBytes,
    createdAt,
  };
  await doc.send(new PutCommand({ TableName: TABLE_FILES, Item: item }));
  return item;
}

// Find one by fileId (scan within user's recent files)
async function getByFileId({ username, fileId }) {
  const res = await doc.send(new QueryCommand({
    TableName: TABLE_FILES,
    KeyConditionExpression: "#pk = :u AND begins_with(#sk, :p)",
    ExpressionAttributeNames: { "#pk": "qut-username", "#sk": "file_sort" },
    ExpressionAttributeValues: { ":u": username, ":p": "FILE#" },
    ScanIndexForward: false,
    Limit: 100, // safety: search recent 100 if needed
  }));
  return (res.Items || []).find(i => i.fileId === fileId) || null;
}

// List my files (Dynamo-style pagination with cursor)
async function listMine({ username, limit = 10, cursor, q }) {
  const ExclusiveStartKey = cursor
    ? JSON.parse(Buffer.from(cursor, 'base64').toString('utf8'))
    : undefined;

  const res = await doc.send(new QueryCommand({
    TableName: TABLE_FILES,
    KeyConditionExpression: "#pk = :u AND begins_with(#sk, :p)",
    ExpressionAttributeNames: { "#pk": "qut-username", "#sk": "file_sort" },
    ExpressionAttributeValues: { ":u": username, ":p": "FILE#" },
    ScanIndexForward: false,
    Limit: Number(limit),
    ExclusiveStartKey,
  }));

  let items = res.Items || [];
  if (q) {
    const needle = String(q).toLowerCase();
    items = items.filter(i => (i.originalName || '').toLowerCase().includes(needle));
  }

  const nextCursor = res.LastEvaluatedKey
    ? Buffer.from(JSON.stringify(res.LastEvaluatedKey), 'utf8').toString('base64')
    : null;

  return { items, nextCursor };
}

module.exports = { createFileItem, getByFileId, listMine };
