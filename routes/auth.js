// routes/auth.js
const express = require('express');
const router = express.Router();
const { signUp, confirmSignUp, login } = require('../services/cognito');

// POST /auth/signup { username, password, email }
router.post('/signup', async (req, res) => {
  try {
    const { username, password, email } = req.body || {};
    if (!username || !password || !email) {
      return res.status(400).json({ error: "username, password, email required" });
    }
    const out = await signUp({ username, password, email });
    return res.json({ ok: true, delivery: out.CodeDeliveryDetails });
  } catch (e) {
    return res.status(400).json({ error: e.name, message: e.message });
  }
});

// POST /auth/confirm { username, code }
router.post('/confirm', async (req, res) => {
  try {
    const { username, code } = req.body || {};
    if (!username || !code) {
      return res.status(400).json({ error: "username, code required" });
    }
    await confirmSignUp({ username, code });
    return res.json({ ok: true });
  } catch (e) {
    return res.status(400).json({ error: e.name, message: e.message });
  }
});

// POST /auth/login { username, password }
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: "username, password required" });
    }
    const tokens = await login({ username, password });
    // Return the IdToken for API auth 
    return res.json({ ok: true, tokens });
  } catch (e) {
    return res.status(400).json({ error: e.name, message: e.message });
  }
});

module.exports = router;

