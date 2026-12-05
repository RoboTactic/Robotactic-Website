export default function ProjectMembersField({ language, initialValue = [] }) {
  const label = language === 'ar' ? 'أعضاء المشروع بصيغة JSON' : 'Project Members (JSON)';
  const value = JSON.stringify(Array.isArray(initialValue) ? initialValue : [], null, 2);

  return <label className="dash-project-members dash-field--full" htmlFor="dash-project-members-json">{label}
    <textarea id="dash-project-members-json" name="members" defaultValue={value} dir="ltr" maxLength="20000" rows="6" />
  </label>;
}
