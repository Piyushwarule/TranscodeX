// services/cognito.js
const {
  CognitoIdentityProviderClient,
  SignUpCommand,
  ConfirmSignUpCommand,
  InitiateAuthCommand,
} = require("@aws-sdk/client-cognito-identity-provider");
const { SecretsManagerClient, GetSecretValueCommand } = require("@aws-sdk/client-secrets-manager");
const crypto = require("crypto");

const REGION = "ap-southeast-2";
const USER_POOL_ID = process.env.COG_USER_POOL_ID || "ap-southeast-2_am2KoLBY1";
const CLIENT_ID     = process.env.COG_CLIENT_ID     || "7aq6lodp41qgd0je0th1pbp5j7";
const CLIENT_SECRET_SECRET_NAME =
  process.env.COG_CLIENT_SECRET_NAME || "n11838817-cognito-client-secret";

const cognito = new CognitoIdentityProviderClient({ region: REGION });
const sm = new SecretsManagerClient({ region: REGION });

async function getClientSecret() {
  const res = await sm.send(new GetSecretValueCommand({ SecretId: CLIENT_SECRET_SECRET_NAME }));
  const payload = JSON.parse(res.SecretString || "{}");
  return payload.clientSecret;
}

function createSecretHash(username, clientId, clientSecret) {
  return crypto.createHmac("SHA256", clientSecret).update(username + clientId).digest("base64");
}

async function signUp({ username, password, email }) {
  const secret = await getClientSecret();
  return cognito.send(new SignUpCommand({
    ClientId: CLIENT_ID,
    SecretHash: secret ? createSecretHash(username, CLIENT_ID, secret) : undefined,
    Username: username,
    Password: password,
    UserAttributes: [{ Name: "email", Value: email }],
  }));
}

async function confirmSignUp({ username, code }) {
  const secret = await getClientSecret();
  return cognito.send(new ConfirmSignUpCommand({
    ClientId: CLIENT_ID,
    SecretHash: secret ? createSecretHash(username, CLIENT_ID, secret) : undefined,
    Username: username,
    ConfirmationCode: code,
  }));
}

async function login({ username, password }) {
  const secret = await getClientSecret();
  const AuthParameters = { USERNAME: username, PASSWORD: password };
  if (secret) AuthParameters.SECRET_HASH = createSecretHash(username, CLIENT_ID, secret);

  const res = await cognito.send(new InitiateAuthCommand({
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: CLIENT_ID,
    AuthParameters,
  }));
  return res.AuthenticationResult; // { IdToken, AccessToken, RefreshToken, ... }
}

module.exports = {
  signUp,
  confirmSignUp,
  login,
  REGION,
  USER_POOL_ID,
};
