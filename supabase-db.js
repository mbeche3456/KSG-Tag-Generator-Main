/**
 * Supabase data layer for KSG Tag Generator.
 * Maps DB rows ↔ app STATE shape.
 */
window.KSGDb = (function () {
  const cache = {
    tags: null,
    logs: null,
    settings: null,
    userStats: null,
    timestamp: null
  };
  let inFlightLoadAll = null;
  const CACHE_DURATION = 60000; // 60 seconds

  function db() {
    return window.KSGSupabase.getClient();
  }

  function enabled() {
    return window.KSGSupabase.isConfigured() && !!db();
  }

  function isCacheValid() {
    return cache.timestamp && (Date.now() - cache.timestamp < CACHE_DURATION);
  }

  function invalidateCache() {
    cache.tags = null;
    cache.logs = null;
    cache.settings = null;
    cache.userStats = null;
    cache.timestamp = null;
  }

  function mapTag(row) {
    if (!row) return null;
    return {
      id: row.id,
      reference_number: row.reference_number,
      full_name: row.full_name,
      department: row.department,
      position: row.position,
      category: row.category,
      id_number: row.id_number,
      p_number: row.p_number,
      id_number_value: row.id_number_value,
      picture_data: row.picture_data,
      status: row.status || 'Active',
      date_generated: row.date_generated,
      updated_at: row.updated_at,
      created_by: row.created_by_email || row.created_by,
    };
  }

  function mapLog(row) {
    return {
      id: row.id,
      msg: row.msg,
      time: row.time,
      user: row.user_email,
      action: row.action || 'general',
      userId: row.user_id,
    };
  }

  function mapSettings(row) {
    if (!row) return null;
    return {
      org: row.org,
      sys: row.sys,
      tagline: row.tagline,
      gov: row.gov,
      darkMode: row.dark_mode,
      qr: row.qr,
      dup: row.dup,
      log: row.log,
      email: row.email,
      tagLayout: row.tag_layout || {},
    };
  }

  function settingsToRow(settings) {
    return {
      id: 'default',
      org: settings.org,
      sys: settings.sys,
      tagline: settings.tagline,
      gov: settings.gov,
      dark_mode: !!settings.darkMode,
      qr: !!settings.qr,
      dup: settings.dup !== false,
      log: settings.log !== false,
      email: !!settings.email,
      tag_layout: settings.tagLayout || {},
      updated_at: new Date().toISOString(),
    };
  }

  function tagToRow(tag, userEmail, userId) {
    const row = {
      reference_number: tag.reference_number,
      full_name: tag.full_name,
      department: tag.department,
      position: tag.position,
      category: tag.category,
      id_number: tag.id_number,
      p_number: tag.p_number,
      id_number_value: tag.id_number_value,
      picture_data: tag.picture_data || null,
      status: tag.status || 'Active',
      date_generated: tag.date_generated || new Date().toISOString(),
      updated_at: tag.updated_at || null,
      created_by: (userId && userId !== 'system') ? userId : null,
      created_by_email: tag.created_by || userEmail,
    };

    if (tag.id) {
      row.id = tag.id;
    }

    return row;
  }

  let userStatsAt = 0;
  let inFlightUserStats = null;

  async function getActiveUsersStats(force = false) {
    if (!force && cache.userStats && (Date.now() - userStatsAt) < 30000) {
      return cache.userStats;
    }
    if (inFlightUserStats) return inFlightUserStats;

    const sb = db();
    if (!sb) return { totalActive: 0, newThisWeek: 0, pendingCount: 0 };

    inFlightUserStats = (async () => {
      try {
        const { data, error } = await sb.from('profiles').select('id, status, created_at');
        if (error) throw error;
        const rows = data || [];
        const activeRows = rows.filter(r => !r.status || r.status === 'active');
        const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const newThisWeek = activeRows.filter(r => r.created_at && new Date(r.created_at).getTime() >= weekAgo).length;
        const pendingCount = rows.filter(r => r.status === 'pending').length;
        const stats = {
          totalActive: activeRows.length,
          newThisWeek,
          pendingCount,
        };
        cache.userStats = stats;
        userStatsAt = Date.now();
        return stats;
      } finally {
        inFlightUserStats = null;
      }
    })();

    return inFlightUserStats;
  }

  async function loadAll(forceRefresh = false) {
    if (!forceRefresh && isCacheValid() && cache.tags && cache.logs && cache.settings && cache.userStats) {
      return {
        tags: cache.tags,
        logs: cache.logs,
        settings: cache.settings,
        userStats: cache.userStats
      };
    }

    if (inFlightLoadAll) return inFlightLoadAll;

    const sb = db();
    if (!sb) throw new Error('Supabase not configured');

    inFlightLoadAll = (async () => {
      try {
        const [tagsRes, logsRes, settingsRes, userStats] = await Promise.all([
          sb.from('tags').select('*').order('date_generated', { ascending: false }),
          sb.from('activity_logs').select('*').order('time', { ascending: false }).limit(200),
          sb.from('app_settings').select('*').eq('id', 'default').maybeSingle(),
          getActiveUsersStats().catch(() => null),
        ]);

        if (tagsRes.error) throw tagsRes.error;
        if (logsRes.error) throw logsRes.error;
        if (settingsRes.error) throw settingsRes.error;

        const result = {
          tags: (tagsRes.data || []).map(mapTag),
          logs: (logsRes.data || []).map(mapLog),
          settings: mapSettings(settingsRes.data),
          userStats: userStats || { totalActive: 0, newThisWeek: 0, pendingCount: 0 },
        };

        cache.tags = result.tags;
        cache.logs = result.logs;
        cache.settings = result.settings;
        cache.userStats = result.userStats;
        cache.timestamp = Date.now();

        return result;
      } finally {
        inFlightLoadAll = null;
      }
    })();

    return inFlightLoadAll;
  }

  async function insertTag(tag, userEmail, userId) {
    const sb = db();
    const row = tagToRow(tag, userEmail, userId);
    let { data, error } = await sb
      .from('tags')
      .insert(row)
      .select('*')
      .single();
    if (error && /picture_data/i.test(error.message || '') && !row.picture_data) {
      const { picture_data, ...rowWithoutPicture } = row;
      ({ data, error } = await sb.from('tags').insert(rowWithoutPicture).select('*').single());
    }
    if (error) throw error;
    const mapped = mapTag(data);
    if (Array.isArray(cache.tags)) cache.tags.unshift(mapped);
    cache.timestamp = Date.now();
    return mapped;
  }

  async function insertTags(tags, userEmail, userId) {
    const sb = db();
    const rows = tags.map((t) => tagToRow(t, userEmail, userId));
    let { data, error } = await sb.from('tags').insert(rows).select('*');
    if (error && /picture_data/i.test(error.message || '')) {
      const rowsWithoutPicture = rows.map(({ picture_data, ...rest }) => rest);
      ({ data, error } = await sb.from('tags').insert(rowsWithoutPicture).select('*'));
    }
    if (error) throw error;
    const mapped = (data || []).map(mapTag);
    if (Array.isArray(cache.tags)) cache.tags.unshift(...mapped);
    cache.timestamp = Date.now();
    return mapped;
  }

  async function updateTag(tag) {
    const sb = db();
    const { data, error } = await sb
      .from('tags')
      .update({
        full_name: tag.full_name,
        department: tag.department,
        position: tag.position,
        status: tag.status,
        p_number: tag.p_number,
        id_number_value: tag.id_number_value,
        picture_data: tag.picture_data || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', tag.id)
      .select('*')
      .single();
    if (error) throw error;
    const mapped = mapTag(data);
    if (Array.isArray(cache.tags)) {
      const idx = cache.tags.findIndex((item) => String(item.id) === String(mapped.id));
      if (idx !== -1) cache.tags[idx] = mapped;
    }
    cache.timestamp = Date.now();
    return mapped;
  }

  async function deleteTag(id) {
    const sb = db();
    const { error } = await sb.from('tags').delete().eq('id', id);
    if (error) throw error;
    if (Array.isArray(cache.tags)) {
      cache.tags = cache.tags.filter((item) => String(item.id) !== String(id));
    }
  }

  async function deleteTags(ids) {
    const sb = db();
    if (!Array.isArray(ids) || ids.length === 0) {
      throw new Error('No tag IDs provided for deletion');
    }
    const { error } = await sb.from('tags').delete().in('id', ids);
    if (error) throw error;
    if (Array.isArray(cache.tags)) {
      const idSet = new Set(ids.map(String));
      cache.tags = cache.tags.filter((item) => !idSet.has(String(item.id)));
    }
  }

  async function deleteAllTags() {
    const sb = db();
    const { error } = await sb.from('tags').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) throw error;
    cache.tags = [];
  }

  async function insertLog(msg, userEmail, userId, action = 'general') {
    const sb = db();
    const payload = {
      msg,
      user_email: userEmail || 'system',
      time: new Date().toISOString(),
      action: action,
      user_id: (userId && userId !== 'system') ? userId : null,
    };
    let { error } = await sb.from('activity_logs').insert(payload);
    if (error && /(action|user_id)/i.test(error.message || '')) {
      ({ error } = await sb.from('activity_logs').insert({
        msg: payload.msg,
        user_email: payload.user_email,
        time: payload.time,
      }));
    }
    if (error) throw error;
    cache.logs = null;
  }

  async function getLogs(limit = 200) {
    const sb = db();
    const { data, error } = await sb
      .from('activity_logs')
      .select('*')
      .order('time', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data || []).map(mapLog);
  }

  async function clearLogs(userRole) {
    if (userRole !== 'admin' && userRole !== 'superadmin') {
      throw new Error('Only admins can clear logs');
    }
    const sb = db();
    const { error } = await sb.from('activity_logs').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) throw error;
    cache.logs = null;
  }

  async function upsertSettings(settings) {
    const sb = db();
    const { data, error } = await sb
      .from('app_settings')
      .upsert(settingsToRow(settings), { onConflict: 'id' })
      .select('*')
      .single();
    if (error) throw error;
    const mapped = mapSettings(data);
    cache.settings = mapped;
    return mapped;
  }

  async function getProfile(userId) {
    const sb = db();
    const { data, error } = await sb.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error) throw error;
    return data;
  }

  async function insertProfile(userId, fullName, email, role = 'admin') {
    const sb = db();
    const dbRole = role === 'user' ? 'admin' : role;
    const { data, error } = await sb.from('profiles').upsert({
      id: userId,
      full_name: fullName,
      email: email,
      role: dbRole,
      status: 'pending'
    }, { onConflict: 'id' }).select().single();
    if (error) throw error;
    return data;
  }

  async function getPendingUsers() {
    const sb = db();
    const { data, error } = await sb.from('profiles').select('*').eq('status', 'pending');
    if (error) throw error;
    return data || [];
  }

  async function updateUserStatus(userId, status) {
    const sb = db();
    const { data, error } = await sb.from('profiles').update({ status }).eq('id', userId).select().single();
    if (error) throw error;
    cache.userStats = null;
    return data;
  }

  async function testConnection() {
    const sb = db();
    if (!sb) return { ok: false, message: 'Not configured' };
    
    try {
      const { error } = await sb.from('app_settings').select('id').limit(1);
      if (error) {
        // Provide more specific error messages
        if (error.message.includes('Invalid API key') || error.message.includes('JWT')) {
          return { ok: false, message: 'Invalid anon key. Please check you are using the ANON key (not service role key) from Supabase Dashboard → Project Settings → API.' };
        }
        if (error.message.includes('schema') || error.message.includes('relation')) {
          return { ok: false, message: 'Database schema not found. Please run the schema.sql file in Supabase SQL Editor.' };
        }
        return { ok: false, message: error.message };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, message: e.message || 'Connection failed' };
    }
  }

  return {
    enabled,
    loadAll,
    insertTag,
    insertTags,
    updateTag,
    deleteTag,
    deleteTags,
    deleteAllTags,
    insertLog,
    getLogs,
    clearLogs,
    upsertSettings,
    getProfile,
    insertProfile,
    getPendingUsers,
    getActiveUsersStats,
    updateUserStatus,
    testConnection,
    mapTag,
    invalidateCache,
  };
})();
