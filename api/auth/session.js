const { requireSession } = require('../../lib/auth');

module.exports = async (req, res) => {
  const adminId = await requireSession(req);
  res.status(200).json({ loggedIn: !!adminId });
};
