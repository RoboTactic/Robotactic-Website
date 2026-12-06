// The first recognition period: one combined October–November 2026 edition (not two months).
// Names and department assignments exactly as announced. They are matched to existing member
// records by scripts/createInitialRecognition.js; this file never creates a member and holds no ids.
// The Department of the Month for this period is the Technical Department (approved 2026-12-06).
// Like the names, it is given by its label (the department's own name) and matched to the department
// record when the draft is prepared.
module.exports = {
  start_month: "2026-10",
  end_month: "2026-11",
  message_ar: "نبارك لأعضاء شهري أكتوبر ونوفمبر المتميزين في كل قسم على جهودهم الرائعة وعطائهم المستمر، فخورون بكم وبإنجازاتكم 🌟👏\nشكراً لتفانيكم، ومنها للأعلى دائماً بإذن الله 🚀✨",
  // English text of the announcement above, as approved on 2026-12-06 (the original was issued in Arabic only).
  message_en: "Congratulations to the outstanding members of October and November across all departments for their remarkable efforts and continued contributions. We’re proud of you and all that you’ve achieved! 🌟👏\nThank you for your dedication. Wishing you continued success as you reach even greater heights, God willing! 🚀✨",
  // Announced names a person has checked against the team records: announced name -> registered
  // name. Confirmed on 2026-12-06: the same person, whose record carries an extra middle name.
  // A confirmation is used only when the registered name matches exactly one member of that department.
  confirmed: {
    "رحمت الله عبدالقهار الرحماني": "رحمت الله عبدالقهار مولاداد الرحماني",
  },
  featured_department: { name_ar: "القسم التقني", name_en: "Technical Department" },
  departments: [
    { name_ar: "الموارد البشرية", name_en: "Human Resources", members: ["ليان محمد صيقل", "ليان أحمد الغامدي"] },
    { name_ar: "العلاقات العامة", name_en: "Public Relations", members: ["ليان عمر البقمي", "رحمت الله عبدالقهار الرحماني"] },
    { name_ar: "التخطيط", name_en: "Planning", members: ["تولين محمود العطوي", "لبنى محمد هديش"] },
    { name_ar: "التقني", name_en: "Technical", members: ["محمد علي سلت", "كرم عصام مغربل"] },
    { name_ar: "البرامج", name_en: "Programs", members: ["بدر فهد الجعيد", "شذى عمر باعربي"] },
    { name_ar: "السفراء", name_en: "Ambassadors", members: ["جنى زيد المالكي"] },
    { name_ar: "التسويق والإعلام", name_en: "Marketing & Media", members: ["تهاني ماجد الغامدي", "رنيم هشام بامفلح"] },
  ],
};
