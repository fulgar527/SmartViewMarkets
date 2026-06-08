const supabase = require('../supabaseClient');

module.exports = async function adminMiddleware(req, res, next) {
  const { data, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', req.user.id)
    .single();
  if (error || !data || data.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};
