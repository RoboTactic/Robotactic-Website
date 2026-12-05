const repository = require("../database/dashboardLookupRepository");

module.exports = {
  competitions: (pool) => repository.competitions(pool),
  projectCategories: (pool) => repository.projectCategories(pool),
};
