const supabase = require('../supabaseClient');

async function createPost(userId, data) {
  const { symbol,asset_type='crypto',direction,entry_price,target_price,stop_loss,reasoning,timeframe } = data;
  const { data: post, error } = await supabase.from('social_posts')
    .insert({ user_id:userId,symbol,asset_type,direction,entry_price,target_price,stop_loss,reasoning,timeframe })
    .select('*, profiles(username,avatar_url)').single();
  if (error) throw new Error(error.message);
  return post;
}

async function getFeed({ limit=20, offset=0, symbol, direction, userId }) {
  let q = supabase.from('social_posts')
    .select('*, profiles(username,avatar_url)')
    .order('created_at', { ascending: false })
    .range(offset, offset+parseInt(limit)-1);
  if (symbol) q = q.eq('symbol', symbol);
  if (direction) q = q.eq('direction', direction);
  if (userId) q = q.eq('user_id', userId);
  const { data } = await q;
  return data || [];
}

async function likePost(userId, postId) {
  const { data: ex } = await supabase.from('social_likes').select('id').eq('user_id',userId).eq('post_id',postId).single();
  if (ex) { await supabase.from('social_likes').delete().eq('id',ex.id); return { liked: false }; }
  await supabase.from('social_likes').insert({ user_id:userId, post_id:postId });
  return { liked: true };
}

async function addComment(userId, postId, text) {
  const { data, error } = await supabase.from('social_comments')
    .insert({ user_id:userId,post_id:postId,text })
    .select('*, profiles(username,avatar_url)').single();
  if (error) throw new Error(error.message);
  return data;
}

async function getComments(postId) {
  const { data } = await supabase.from('social_comments').select('*, profiles(username,avatar_url)').eq('post_id',postId).order('created_at');
  return data || [];
}

async function deletePost(userId, postId) {
  const { error } = await supabase.from('social_posts').delete().eq('id',postId).eq('user_id',userId);
  if (error) throw new Error(error.message);
}

async function followTrader(followerId, traderId) {
  if (followerId===traderId) throw new Error('Cannot follow yourself');
  const { data: ex } = await supabase.from('copy_follows').select('id').eq('follower_id',followerId).eq('trader_id',traderId).single();
  if (ex) throw new Error('Already following');
  const { data, error } = await supabase.from('copy_follows').insert({ follower_id:followerId,trader_id:traderId,copy_percent:10 }).select().single();
  if (error) throw new Error(error.message);
  return data;
}

async function unfollowTrader(followerId, traderId) {
  await supabase.from('copy_follows').delete().eq('follower_id',followerId).eq('trader_id',traderId);
}

async function getFollowing(userId) {
  const { data } = await supabase.from('copy_follows').select('*, profiles!copy_follows_trader_id_fkey(username,avatar_url)').eq('follower_id',userId);
  return data || [];
}

async function updateCopyPercent(followerId, traderId, copy_percent) {
  if (copy_percent<1||copy_percent>100) throw new Error('Must be 1–100');
  const { data, error } = await supabase.from('copy_follows').update({ copy_percent }).eq('follower_id',followerId).eq('trader_id',traderId).select().single();
  if (error) throw new Error(error.message);
  return data;
}

async function mirrorTrade(traderId, traderTrade) {
  const { data: followers } = await supabase.from('copy_follows').select('*, accounts!copy_follows_follower_id_fkey(balance,user_id)').eq('trader_id',traderId).eq('active',true);
  if (!followers?.length) return [];
  const mirrored = [];
  for (const f of followers) {
    try {
      const bal = f.accounts?.balance || 0;
      const amt = Math.min((bal*f.copy_percent)/100, bal*0.1);
      if (amt < 1) continue;
      const { data: acc } = await supabase.from('accounts').select('balance').eq('user_id',f.follower_id).single();
      if (!acc||acc.balance<amt) continue;
      const qty = amt/traderTrade.price;
      await supabase.from('accounts').update({ balance: acc.balance-amt }).eq('user_id',f.follower_id);
      const { data: pos } = await supabase.from('positions').select('*').eq('user_id',f.follower_id).eq('pair',traderTrade.pair).single();
      if (pos) { const nq=pos.qty+qty,ne=(pos.qty*pos.entry_price+qty*traderTrade.price)/nq; await supabase.from('positions').update({qty:nq,entry_price:ne}).eq('id',pos.id); }
      else await supabase.from('positions').insert({ user_id:f.follower_id,pair:traderTrade.pair,qty,entry_price:traderTrade.price });
      await supabase.from('trades').insert({ user_id:f.follower_id,pair:traderTrade.pair,side:'BUY',price:traderTrade.price,qty,amount_usd:amt,trade_type:'copy',copy_from:traderId });
      mirrored.push(f.follower_id);
    } catch {}
  }
  return mirrored;
}

async function getTopTraders(limit=20) {
  const { data } = await supabase.from('leaderboard').select('*').limit(limit);
  return data || [];
}

module.exports = { createPost,getFeed,likePost,addComment,getComments,deletePost,followTrader,unfollowTrader,getFollowing,updateCopyPercent,mirrorTrade,getTopTraders };
