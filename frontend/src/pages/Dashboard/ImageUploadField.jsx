import { useEffect, useState } from 'react';
import { RequiredMarker } from './FormGuidance';

export default function ImageUploadField({ language, currentUrl = '', required = false }) {
  const [preview, setPreview] = useState('');
  const [fileName, setFileName] = useState('');
  const [url, setUrl] = useState(currentUrl);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const ar = language === 'ar';
  useEffect(() => setUrl(currentUrl), [currentUrl]);

  return <fieldset className="dash-image-field dash-field--full">
    <legend>{ar ? 'الصورة' : 'Image'} <RequiredMarker required={required}/></legend>
    <label>
      {ar ? 'رابط الصورة' : 'Image URL'}
      <input name="image_url" type="url" dir="ltr" value={url} onChange={(event) => { setUrl(event.target.value); if (!fileName) setPreview(event.target.value); }} placeholder="https://…" maxLength="4000" />
    </label>
    <label>
      {ar ? 'أو ارفع صورة من جهازك' : 'Or upload an image from your device'}
    <span className="dash-upload-control">
      <span className="dash-file-trigger">{ar ? 'اختيار صورة' : 'Choose image'}</span>
      <span className="dash-file-name" aria-live="polite">{fileName || (ar ? 'لم تُحدَّد صورة' : 'No image selected')}</span>
      <input className="dash-file-input" name="image_file" type="file" accept="image/jpeg,image/png,image/webp" aria-label={ar ? 'اختيار صورة من الجهاز' : 'Choose an image from your device'} onChange={(event) => {
        const file = event.target.files?.[0];
        setFileName(file?.name || '');
        setPreview(file ? URL.createObjectURL(file) : '');
      }} />
    </span>
    <span className="dash-secondary">{ar
      ? 'JPEG أو PNG أو WebP، حتى 5 ميغابايت. الصورة المرفوعة عامة وتحل محل الرابط عند الحفظ.'
      : 'JPEG, PNG, or WebP, up to 5 MB. Uploaded images are public and replace the URL when saved.'}</span>
    </label>
    {(preview || url || currentUrl) && <img className="dash-image-preview" src={preview || url || currentUrl}
      alt={ar ? 'معاينة الصورة' : 'Image preview'} />}
  </fieldset>;
}
