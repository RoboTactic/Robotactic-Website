// Reviewed backend SQL needs. Used by the role audit and disposable DB tests.
// Changes here do not grant permissions; runtimePermissions.sql needs review too.
const { resources } = require("../services/adminContentService");
const { fields: aboutFields } = require("../database/aboutRepository");

const tables = Object.fromEntries(Object.values(resources).map(({ table, fields }) => [table, {
  insert: Object.keys(fields), update: [...Object.keys(fields), "updated_at"], delete: true,
}]));
Object.assign(tables, {
  admin_users: {
    insert: ["full_name", "login_name", "email", "phone", "role_code", "password_hash"],
    update: ["full_name", "login_name", "email", "phone", "role_code", "password_hash", "is_active", "updated_at"], delete: true,
  },
  admin_user_permissions: { insert: ["user_id", "scope"], update: [], delete: true },
  workshop_presenters: { insert: ["workshop_id", "name", "is_public", "display_order"], update: [], delete: true },
  project_members: { insert: ["project_id", "name", "linkedin_url", "x_url", "display_order"], update: [], delete: true },
  competition_supervisors: { insert: ["competition_id", "name_ar", "name_en", "title_ar", "title_en", "linkedin_url", "display_order"], update: [], delete: true },
  site_settings: { insert: [], update: ["event_start_at", "updated_at"], delete: false },
  about_page: { insert: [], update: [...aboutFields, "updated_at"], delete: false },
  team_departments: { insert: ["icon", "name_ar", "name_en", "display_order"], update: ["icon", "name_ar", "name_en", "display_order", "updated_at"], delete: true },
  team_department_leaders: { insert: ["department_id", "role_ar", "role_en", "name_ar", "name_en", "display_order"], update: ["role_ar", "role_en", "name_ar", "name_en", "display_order", "updated_at"], delete: true },
  team_committees: { insert: ["department_id", "name_ar", "name_en", "is_general", "display_order"], update: ["name_ar", "name_en", "is_general", "display_order", "updated_at"], delete: true },
  team_committee_members: { insert: ["committee_id", "name_ar", "name_en", "role_ar", "role_en", "is_lead", "display_order"], update: ["name_ar", "name_en", "role_ar", "role_en", "is_lead", "display_order", "updated_at"], delete: true },
  recognition_periods: {
    insert: ["slug", "period_start", "period_end", "label_ar", "label_en", "message_ar", "message_en", "featured_department_id"],
    update: ["slug", "period_start", "period_end", "label_ar", "label_en", "message_ar", "message_en", "featured_department_id", "status", "published_at", "snapshot", "updated_at"],
    delete: true,
  },
  recognition_period_members: { insert: ["period_id", "member_id", "department_id", "display_order"], update: [], delete: true },
  recognition_department_rules: { insert: [], update: [], delete: false },
  public_section_visibility: { insert: ["section_key", "is_visible"], update: ["is_visible", "updated_at"], delete: false },
  feature_visibility: { insert: [], update: ["state", "updated_at", "updated_by"], delete: false },
  admin_audit_log: { insert: ["actor_id", "actor_login", "action", "target_type", "target_id", "target_label", "detail"], update: [], delete: false },
  project_categories: { insert: [], update: [], delete: false },
  timeline_events: { insert: [], update: [], delete: false },
  faqs: { insert: [], update: [], delete: false },
  analytics_dedup: { insert: ["page_key", "page_browser_key", "last_counted_at"], update: ["last_counted_at"], delete: true },
  analytics_visits: { insert: ["bucket_start", "page_key", "source", "device", "browser", "visits"], update: ["visits"], delete: true },
  analytics_coverage: { insert: [], update: ["started_at", "started_bucket", "pruned_through"], delete: false },
});

/*
  The reviewed SECURITY DEFINER functions the runtime role may EXECUTE: Face Lab (migrations 013, 017,
  D20) and the League (018–025). Each runs as its schema's non-login owner role with a pinned search_path;
  the role audit refuses any other executable SECURITY DEFINER function, and these too unless their owner,
  search_path and PUBLIC access are as reviewed. Exact signatures (regprocedure text, no spaces).
  Changes here grant nothing: the migrations' own GRANT lists do.
*/
const definerFunctions = Object.freeze({
  arcade: Object.freeze({
    owner: "arcade_facelab_owner",
    functions: Object.freeze([
      "arcade.facelab_check(text,uuid,integer,smallint[])", "arcade.facelab_cleanup()",
      "arcade.facelab_create_round(text,text)", "arcade.facelab_get_round(text,uuid,text)",
    ]),
  }),
  arcade_round: Object.freeze({
    owner: "arcade_round_owner",
    functions: Object.freeze([
      "arcade_round.cleanup_rate_counters(integer)", "arcade_round.cleanup_rounds(integer)",
      "arcade_round.commit_batch(text,uuid,integer,bytea,bytea,jsonb,text[],boolean,jsonb)",
      "arcade_round.commit_league_batch(text,uuid,integer,bytea,bytea,jsonb,text[],boolean,jsonb,jsonb)",
      "arcade_round.create_player(text,text,bytea,text)", "arcade_round.current_player(text)", "arcade_round.forget_device(text)",
      "arcade_round.league_admin_audit_list(integer)", "arcade_round.league_admin_exclude(text,uuid,text)",
      "arcade_round.league_admin_finalize(text,bigint,text)", "arcade_round.league_final_podium(text)", "arcade_round.league_finalization_status()",
      "arcade_round.league_admin_schedule()", "arcade_round.league_admin_set_schedule(timestamp with time zone,timestamp with time zone,integer)",
      "arcade_round.league_admin_players(text,integer)", "arcade_round.league_admin_rename(text,uuid,text)",
      "arcade_round.league_admin_reset(text)", "arcade_round.league_admin_reset_player(text,uuid)",
      "arcade_round.league_admin_resets()", "arcade_round.league_admin_undo_reset(text,bigint)",
      "arcade_round.league_admin_results(text,integer)", "arcade_round.league_admin_set_hidden(text,uuid,boolean)",
      "arcade_round.league_player_summary(text,timestamp with time zone)", "arcade_round.league_publication_latest()", "arcade_round.league_publish(text)",
      "arcade_round.league_published_board(text,text,text)", "arcade_round.league_published_game_board(text,text)",
      "arcade_round.league_published_standing(text,text)",
      "arcade_round.league_status(text,timestamp with time zone)",
      "arcade_round.load_league_round(text,uuid)", "arcade_round.load_round(text,uuid)",
      "arcade_round.open_circuit_round(text,uuid,text,smallint,bytea,bytea,text[],uuid)",
      "arcade_round.open_league_round(text,uuid,text,text,smallint,bytea,bytea,text[],uuid,timestamp with time zone)",
      "arcade_round.open_round(text,uuid,text,text,smallint,bytea,bytea,text[])",
      "arcade_round.quarantine_league_board(text,uuid,text,uuid,text)", "arcade_round.quarantine_reserved_board(text,uuid,text,uuid,text)",
      "arcade_round.release_stale_reservations(integer)", "arcade_round.reserve_circuit_board(text,uuid,text,bigint,text[])",
      "arcade_round.reserve_league_board(text,uuid,text,bigint,text[],timestamp with time zone)",
      "arcade_round.restore_player(text,text,bytea,text)",
    ]),
  }),
});

module.exports = { roleName: "robotactic_app", tables, definerFunctions };
