import { useRef, useState } from 'react';

export default function WorkshopPresentersField({ language, initial = [] }) {
  const ar = language === 'ar';
  const [rows, setRows] = useState(() => initial.length
    ? initial.map(({ id, name, is_public }) => ({ key: id, name, is_public }))
    : [{ key: 0, name: '', is_public: false }]);
  const nextKey = useRef(-1);
  const update = (key, values) => setRows(current => current.map(row => row.key === key ? { ...row, ...values } : row));
  const presenters = rows.filter(row => row.name.trim()).map(({ name, is_public }) => ({ name: name.trim(), is_public }));

  return <fieldset className="dash-field--full dash-supervisors">
    <legend>{ar ? 'متحدثو الورشة' : 'Workshop speakers'}</legend>
    <input type="hidden" name="presenters" value={JSON.stringify(presenters)} />
    {rows.map((row, index) => <div className="dash-supervisors__item" key={row.key}>
      <label>{ar ? 'اسم المتحدث (اختياري)' : 'Speaker name (optional)'}
        <input type="text" dir="auto" value={row.name} maxLength={4000}
          onChange={event => update(row.key, { name: event.target.value })} />
      </label>
      <label className="dash-checkbox-label">
        <span>{ar ? 'إظهار اسم المتحدث للزوار' : 'Show speaker name to visitors'}</span>
        <input type="checkbox" checked={row.is_public} onChange={event => update(row.key, { is_public: event.target.checked })} />
      </label>
      {rows.length > 1 && <button type="button" className="dash-action"
        aria-label={ar ? `إزالة المتحدث ${index + 1}` : `Remove speaker ${index + 1}`}
        onClick={() => setRows(current => current.filter(item => item.key !== row.key))}>
        {ar ? 'إزالة' : 'Remove'}
      </button>}
    </div>)}
    <button type="button" className="dash-action" onClick={() => {
      const key = nextKey.current--;
      setRows(current => [...current, { key, name: '', is_public: false }]);
    }}>{ar ? 'إضافة متحدث آخر' : 'Add another speaker'}</button>
  </fieldset>;
}
