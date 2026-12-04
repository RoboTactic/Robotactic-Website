import { useEffect, useState } from 'react';
import { useDashboardData } from '../../services/api/useDashboardData';
import { messageForError } from './errorMessages';
import { RequiredMarker } from './FormGuidance';

export default function ProjectCategorySelect({ language, defaultValue, onSessionExpired, required = false }) {
  const { data: categories = [], failure } = useDashboardData('/admin/lookups/project-categories', onSessionExpired);
  const [selected, setSelected] = useState(String(defaultValue ?? ''));
  useEffect(() => setSelected(String(defaultValue ?? '')), [defaultValue]);
  const text = (ar, en) => language === 'ar' ? ar : en;
  return <div className="dash-field">
    <label htmlFor="dash-project-category">{text('الفئة', 'Category')} <RequiredMarker required={required}/></label>
    <select id="dash-project-category" name="category_id" value={selected} onChange={(event) => setSelected(event.target.value)} required={required}>
      <option value="">{text('اختر الفئة…', 'Choose a category…')}</option>
      {categories.map((category) => <option key={category.id} value={category.id}>{category[`name_${language}`] || category.name_ar || category.name_en}</option>)}
    </select>
    {failure && <p className="dash-form-status" role="alert">{messageForError(failure, language)}</p>}
  </div>;
}
