// middleware/groups.js
function requireGroup(group) {
  return (req, res, next) => {
    // req.user is set by requireAuth (Cognito ID token claims)
    const claim = req.user?.['cognito:groups'] || req.user?.groups || [];
    const groups = Array.isArray(claim)
      ? claim
      : String(claim || '').split(',').map(s => s.trim()).filter(Boolean);

    if (groups.includes(group)) return next();
    return res.status(403).json({ error: 'forbidden', message: `Requires group: ${group}` });
  };
}

module.exports = { requireGroup };
