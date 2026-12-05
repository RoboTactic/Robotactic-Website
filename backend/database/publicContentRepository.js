async function getSiteSettings(pool) {
  const { rows } = await pool.query(`SELECT event_start_at, event_end_at, event_location_ar, event_location_en, general_registration_url, official_email FROM site_settings WHERE id = 1`);
  return rows[0] || null;
}

async function getCompetitions(pool) {
  const { rows } = await pool.query(`
    SELECT c.id, c.name_ar, c.name_en, c.description_ar, c.description_en, c.category_code,
           c.requirements_ar, c.requirements_en, c.audience_type, c.team_size_min, c.team_size_max,
           c.max_teams, c.start_at, c.end_at, c.registration_status, c.registration_url, c.image_url,
           c.is_featured, c.featured_order, COALESCE(supervisors.items, '[]'::json) AS supervisors
    FROM competitions c
    LEFT JOIN LATERAL (
      SELECT json_agg(json_build_object('id', cs.id, 'name_ar', cs.name_ar, 'name_en', cs.name_en,
        'title_ar', cs.title_ar, 'title_en', cs.title_en, 'linkedin_url', cs.linkedin_url)
        ORDER BY cs.display_order ASC NULLS LAST, cs.id ASC) AS items
      FROM competition_supervisors cs WHERE cs.competition_id = c.id
    ) supervisors ON TRUE
    WHERE c.status = 'published'
    ORDER BY c.is_featured DESC, c.featured_order ASC NULLS LAST, c.id ASC
  `);
  return rows;
}

async function getWorkshops(pool) {
  const { rows } = await pool.query(`
    SELECT w.id, w.title_ar, w.title_en, w.description_ar, w.description_en, w.image_url,
           w.start_at, w.end_at, w.capacity, w.available_seats, w.registration_status, w.registration_url,
           w.is_featured, w.featured_order, COALESCE(public_speakers.names, '[]'::json) AS speakers
    FROM workshops w
    LEFT JOIN LATERAL (
      SELECT json_agg(p.name ORDER BY p.display_order, p.id) AS names
      FROM workshop_presenters p
      WHERE p.workshop_id = w.id AND p.is_public = TRUE
    ) public_speakers ON TRUE
    WHERE w.status = 'published' ORDER BY w.start_at ASC, w.id ASC
  `);
  return rows;
}

async function getProjects(pool) {
  const { rows } = await pool.query(`
    SELECT p.id, p.name_ar, p.name_en, p.description_ar, p.description_en, p.project_type,
           p.category_id, pc.name_ar AS category_name_ar, pc.name_en AS category_name_en,
           p.image_url, p.team_name, p.team_leader_name, p.project_url, p.video_url,
           p.technologies, p.stage_ar, p.stage_en, p.is_featured, p.featured_order,
           COALESCE(members.items, '[]'::json) AS members
    FROM projects p
    LEFT JOIN project_categories pc ON pc.id = p.category_id AND pc.is_active = TRUE
    LEFT JOIN LATERAL (
      SELECT json_agg(json_build_object('id', pm.id, 'name', pm.name, 'linkedin_url', pm.linkedin_url,
        'x_url', pm.x_url, 'display_order', pm.display_order)
        ORDER BY pm.display_order ASC NULLS LAST, pm.id ASC) AS items
      FROM project_members pm WHERE pm.project_id = p.id
    ) members ON TRUE
    WHERE p.status = 'published'
    ORDER BY p.is_featured DESC, p.featured_order ASC NULLS LAST, p.id DESC
  `);
  return rows;
}

async function getAnnouncements(pool) {
  const { rows } = await pool.query(`
    SELECT id, title_ar, title_en, description_ar, description_en, image_url, link_url, start_at, end_at
    FROM announcements
    WHERE status = 'published' AND (start_at IS NULL OR start_at <= CURRENT_TIMESTAMP)
      AND (end_at IS NULL OR end_at > CURRENT_TIMESTAMP)
    ORDER BY start_at DESC NULLS LAST, id DESC
  `);
  return rows;
}

async function getTimelineEvents(pool, currentOnly = false) {
  const where = currentOnly ? "AND start_at <= CURRENT_TIMESTAMP AND end_at > CURRENT_TIMESTAMP" : "";
  const { rows } = await pool.query(`
    SELECT id, title_ar, title_en, description_ar, description_en, start_at, end_at, location_ar, location_en
    FROM timeline_events WHERE status = 'published' ${where} ORDER BY start_at ASC, id ASC
  `);
  return rows;
}

async function getSponsors(pool) {
  const { rows } = await pool.query(`
    SELECT id, name_ar, name_en, description_ar, description_en, logo_url, website_url, category,
      sponsorship_tier_ar, sponsorship_tier_en, display_order, is_featured, is_demo
    FROM sponsors WHERE is_published = TRUE ORDER BY display_order ASC NULLS LAST, id ASC
  `);
  return rows;
}

async function getFaqs(pool) {
  const { rows } = await pool.query(`
    SELECT id, question_ar, question_en, answer_ar, answer_en, display_order
    FROM faqs WHERE is_active = TRUE ORDER BY display_order ASC NULLS LAST, id ASC
  `);
  return rows;
}

async function getTeamMembers(pool) {
  const { rows } = await pool.query(`
    SELECT id, name_ar, name_en, role_ar, role_en, bio_ar, bio_en, image_url,
      public_email, contact_url, linkedin_url, x_url, display_order
    FROM event_team_members WHERE status = 'published' ORDER BY display_order ASC, id ASC
  `);
  return rows;
}

module.exports = { getTeamMembers, getSiteSettings, getCompetitions, getWorkshops, getProjects, getAnnouncements, getTimelineEvents, getSponsors, getFaqs };
