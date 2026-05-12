// middleware/auth.js
const { REGION, USER_POOL_ID } = require("../services/cognito");

let createRemoteJWKSet, jwtVerify;

(async () => {
  // Dynamically import ESM-only jose
  const jose = await import("jose");
  createRemoteJWKSet = jose.createRemoteJWKSet;
  jwtVerify = jose.jwtVerify;
})();

const ISSUER = `https://cognito-idp.${REGION}.amazonaws.com/${USER_POOL_ID}`;
const JWKS = createRemoteJWKSet
  ? createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`))
  : null;

exports.issueToken = () => {
  throw new Error("issueToken is not used with Cognito. Use /auth/login to obtain tokens from Cognito.");
};

exports.requireAuth = () => {
  return async (req, res, next) => {
    try {
      // Wait until jose is ready
      if (!jwtVerify || !createRemoteJWKSet) {
        return res.status(500).json({ error: "JWT library not initialized yet" });
      }

      const hdr = req.headers.authorization || "";
      const token = hdr.startsWith("Bearer ") ? hdr.slice(7) : null;
      if (!token) return res.status(401).json({ error: "Missing token" });

      const { payload } = await jwtVerify(token, JWKS, { issuer: ISSUER });

      req.user = {
        sub: payload.sub,
        email: payload.email,
        username: payload["cognito:username"],
        groups: payload["cognito:groups"] || [],
      };
      next();
    } catch (e) {
      return res.status(401).json({ error: "Invalid token", message: e.message });
    }
  };
};

exports.requireRole = (role) => {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Unauthenticated" });
    const groups = req.user.groups || [];
    const ok = groups.includes(role);
    if (!ok) return res.status(403).json({ error: "Forbidden" });
    next();
  };
};
