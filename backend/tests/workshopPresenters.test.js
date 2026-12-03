const test = require("node:test");
const assert = require("node:assert/strict");
const workshops = require("../services/adminContentService");
const { hasScope } = require("../config/roleScopes");

const fields = {
  title_ar: "ورشة تجريبية", title_en: "Test workshop", description_ar: "اختبار",
  description_en: "Test", start_at: "2027-01-05T09:00:00Z",
};

test("workshop creation stores ordered names and defaults visibility to private", async () => {
  const inserted = [];
  const commands = [];
  const client = {
    async query(sql, params) {
      commands.push(sql);
      if (sql.startsWith("INSERT INTO workshops ")) return { rows: [{ id: 5 }] };
      if (sql.startsWith("INSERT INTO workshop_presenters ")) inserted.push(params);
      return { rows: [] };
    },
    release() {},
  };
  await workshops.create({ connect: async () => client }, "workshops", { ...fields, presenters: [
    { name: "  Hidden  " }, { name: "Visible", is_public: true },
  ] });
  assert.deepEqual(inserted, [[5, "Hidden", false, 1], [5, "Visible", true, 2]]);
  assert.equal(commands[0], "BEGIN");
  assert.equal(commands.at(-1), "COMMIT");
});

test("invalid names, visibility and contact details are rejected before a database write", async () => {
  for (const presenters of [null, {}, [null], [{ name: "   " }], [{ name: "Test", is_public: "false" }],
    [{ name: "Test", phone: "000" }], [{ name: "Test", notes: "private" }]]) {
    await assert.rejects(workshops.update({}, "workshops", 1, { presenters }), { statusCode: 400 });
  }
});

test("workshop access stays with the workshop scope", () => {
  assert.equal(hasScope({ role_code: "workshop_manager", permissions: ["workshops"] }, "workshops"), true);
  assert.equal(hasScope({ role_code: "team_member", permissions: ["speakers"] }, "workshops"), false);
});
