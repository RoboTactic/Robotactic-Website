export function RequiredNote({ language }) {
  return <p className="dash-required-note" role="note">
    {language === 'ar' ? 'الحقول المميزة بعلامة (*) إلزامية.' : 'Fields marked with an asterisk (*) are required.'}
  </p>;
}

export function RequiredMarker({ required }) {
  return required ? <span className="dash-required" aria-hidden="true">*</span> : null;
}
