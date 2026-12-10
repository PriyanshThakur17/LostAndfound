import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORIES, LOCATIONS } from '../data/sampleItems';
import { validateLostForm, validateImageFile } from '../utils/validation';
import { formatBytes } from '../utils/helpers';
import { createItem } from '../services/api';
import { useAuth } from '../context/useAuth';
import AiImageSuggestion from '../components/AiImageSuggestion';

/**
 * ReportLost Component — Member 1 Responsibility
 * Route: /report-lost
 * Allows students to report a lost campus item.
 */
function ReportLost() {
  const [formData, setFormData] = useState({
    title: '',
    category: '',
    brand: '',
    model: '',
    color: '',
    distinguishingFeatures: '',
    description: '',
    location: '',
    date: '',
    image: '',
  });

  const [imageFile, setImageFile] = useState(null);
  const [imageMeta, setImageMeta] = useState({
    fileName: '',
    fileSize: '',
  });

  const [errors, setErrors] = useState({});
  const [successMessage, setSuccessMessage] = useState('');
  const [serverError, setServerError] = useState('');
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { isAuthenticated } = useAuth();

  // Handle standard input/select/textarea changes
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));

    // Clear error for field when modified
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (successMessage) {
      setSuccessMessage('');
    }
    if (serverError) {
      setServerError('');
    }
  };

  // Handle image file selection
  const handleImageChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Validate file format and size
    const { isValid, error: imageErr } = validateImageFile(file);
    if (!isValid) {
      setErrors((prev) => ({ ...prev, image: imageErr }));
      e.target.value = '';
      return;
    }

    setImageFile(file);
    setErrors((prev) => ({ ...prev, image: '' }));
    setIsCompressing(true);

    try {
      const previewUrl = URL.createObjectURL(file);
      if (formData.image && formData.image.startsWith('blob:')) {
        URL.revokeObjectURL(formData.image);
      }
      setFormData((prev) => ({ ...prev, image: previewUrl }));
      setImageMeta({
        fileName: file.name,
        fileSize: formatBytes(file.size),
      });
    } catch (err) {
      console.error('Image preview error:', err);
      setErrors((prev) => ({
        ...prev,
        image: 'Failed to process selected image. Please try another file.',
      }));
    } finally {
      setIsCompressing(false);
    }
  };

  const handleApplyAiSuggestions = (suggestion) => {
    setFormData((prev) => ({
      ...prev,
      category: suggestion.category || prev.category,
      description: suggestion.description || prev.description,
      brand: suggestion.brand || prev.brand,
      model: suggestion.model || prev.model,
      color: suggestion.color || prev.color,
      distinguishingFeatures:
        suggestion.distinguishingFeatures || prev.distinguishingFeatures,
    }));
    setErrors((prev) => ({ ...prev, category: '', description: '' }));
  };

  // Clear selected image
  const handleClearImage = () => {
    setFormData((prev) => ({ ...prev, image: '' }));
    setImageFile(null);
    setImageMeta({ fileName: '', fileSize: '' });
    setErrors((prev) => ({ ...prev, image: '' }));

    const fileInput = document.getElementById('item-image');
    if (fileInput) fileInput.value = '';
  };

  // Reset form to initial empty state
  const handleResetForm = () => {
    setFormData({
      title: '',
      category: '',
      brand: '',
      model: '',
      color: '',
      distinguishingFeatures: '',
      description: '',
      location: '',
      date: '',
      image: '',
    });
    setImageFile(null);
    setImageMeta({ fileName: '', fileSize: '' });
    setErrors({});
    setSuccessMessage('');
    setServerError('');

    const fileInput = document.getElementById('item-image');
    if (fileInput) fileInput.value = '';
  };

  // Handle blur to trigger field-level validation feedback
  const handleBlur = (e) => {
    const { name } = e.target;
    const { errors: currentErrors } = validateLostForm(formData);
    if (currentErrors[name]) {
      setErrors((prev) => ({ ...prev, [name]: currentErrors[name] }));
    }
  };

  // Form submission handler
  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    setSuccessMessage('');

    if (!isAuthenticated) {
      setServerError('Please sign in to report a lost item.');
      window.scrollTo({ top: 100, behavior: 'smooth' });
      return;
    }

    const { isValid, errors: validationErrors } = validateLostForm(formData);

    if (!isValid) {
      setErrors(validationErrors);
      const firstErrorKey = Object.keys(validationErrors)[0];
      const element = document.getElementById(`item-${firstErrorKey}`);
      if (element) element.focus();
      return;
    }

    setIsSubmitting(true);
    setServerError('');

    try {
      if (imageFile) {
        const payload = new FormData();
        payload.append('type', 'lost');
        payload.append('title', formData.title.trim());
        payload.append('category', formData.category);
        if (formData.brand.trim()) payload.append('brand', formData.brand.trim());
        if (formData.model.trim()) payload.append('model', formData.model.trim());
        if (formData.color.trim()) payload.append('color', formData.color.trim());
        if (formData.distinguishingFeatures.trim()) {
          payload.append('distinguishingFeatures', formData.distinguishingFeatures.trim());
        }
        payload.append('location', formData.location);
        payload.append('date', formData.date);
        payload.append('description', formData.description.trim());
        payload.append('image', imageFile);
        await createItem(payload);
      } else {
        await createItem({
          type: 'lost',
          title: formData.title.trim(),
          category: formData.category,
          brand: formData.brand.trim() || undefined,
          model: formData.model.trim() || undefined,
          color: formData.color.trim() || undefined,
          distinguishingFeatures: formData.distinguishingFeatures.trim() || undefined,
          description: formData.description.trim(),
          location: formData.location,
          date: formData.date,
        });
      }

      setSuccessMessage('Lost item reported successfully!');
      handleResetForm();
      window.scrollTo({ top: 100, behavior: 'smooth' });
    } catch (err) {
      console.error('Lost item report error:', err);
      setServerError(err.message || 'Failed to submit lost report. Please try again.');
      window.scrollTo({ top: 100, behavior: 'smooth' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const descLength = formData.description.trim().length;

  return (
    <main className="report-lost-page page">
      <div className="report-lost-container container">
        {/* Page Header */}
        <header className="report-lost-header">
          <div className="report-lost-icon-wrapper">
            <span className="report-lost-badge-icon">🔴</span>
          </div>
          <h1 className="report-lost-title">Report Lost Item</h1>
          <p className="report-lost-subtitle">
            Provide details about the item you have lost on campus. Your report will be published so fellow students can help you find it.
          </p>
        </header>

        {/* Server Error Alert */}
        {serverError && (
          <div className="alert alert-error" role="alert" style={{ backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#DC2626', padding: '1rem', borderRadius: '8px', marginBottom: '1.5rem' }}>
            <strong>Submission Error: </strong> {serverError}{' '}
            {!isAuthenticated && <Link to="/login" style={{ textDecoration: 'underline', fontWeight: 600 }}>Sign in</Link>}
          </div>
        )}

        {/* Success Alert Banner */}
        {successMessage && (
          <div className="alert alert-success" role="alert">
            <span className="alert-icon">✅</span>
            <div className="alert-content">
              <strong className="alert-title">Report Submitted</strong>
              <p className="alert-text">{successMessage}</p>
            </div>
            <button
              type="button"
              className="alert-close"
              onClick={() => setSuccessMessage('')}
              aria-label="Close notification"
            >
              ✕
            </button>
          </div>
        )}

        {/* Form Card */}
        <div className="report-lost-card">
          <form onSubmit={handleSubmit} className="report-lost-form" noValidate>
            {/* Item Name */}
            <div className="form-group">
              <label htmlFor="item-title" className="form-label">
                Item Name <span className="required-star">*</span>
              </label>
              <input
                type="text"
                id="item-title"
                name="title"
                value={formData.title}
                onChange={handleChange}
                onBlur={handleBlur}
                placeholder="e.g. AirPods Pro, Blue Backpack, Student ID"
                className={`form-control ${errors.title ? 'form-control--error' : ''}`}
                aria-invalid={!!errors.title}
                aria-describedby={errors.title ? 'item-title-error' : undefined}
              />
              {errors.title && (
                <span className="field-error" id="item-title-error" role="alert">
                  {errors.title}
                </span>
              )}
            </div>

            {/* Category & Location Row */}
            <div className="form-row">
              {/* Category */}
              <div className="form-group">
                <label htmlFor="item-category" className="form-label">
                  Category <span className="required-star">*</span>
                </label>
                <select
                  id="item-category"
                  name="category"
                  value={formData.category}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  className={`form-control ${errors.category ? 'form-control--error' : ''}`}
                  aria-invalid={!!errors.category}
                  aria-describedby={errors.category ? 'item-category-error' : undefined}
                >
                  <option value="">Select Category</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                {errors.category && (
                  <span className="field-error" id="item-category-error" role="alert">
                    {errors.category}
                  </span>
                )}
              </div>

              {/* Location Lost */}
              <div className="form-group">
                <label htmlFor="item-location" className="form-label">
                  Location Lost <span className="required-star">*</span>
                </label>
                <select
                  id="item-location"
                  name="location"
                  value={formData.location}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  className={`form-control ${errors.location ? 'form-control--error' : ''}`}
                  aria-invalid={!!errors.location}
                  aria-describedby={errors.location ? 'item-location-error' : undefined}
                >
                  <option value="">Select Campus Location</option>
                  {LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
                {errors.location && (
                  <span className="field-error" id="item-location-error" role="alert">
                    {errors.location}
                  </span>
                )}
              </div>
            </div>

            {/* Optional Identifying Details (improves AI Matching accuracy) */}
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="item-brand" className="form-label">
                  Brand <span className="optional-tag">(Optional)</span>
                </label>
                <input
                  type="text"
                  id="item-brand"
                  name="brand"
                  value={formData.brand}
                  onChange={handleChange}
                  placeholder="e.g. Apple, Dell, Nike, Casio"
                  className="form-control"
                  maxLength={80}
                />
              </div>
              <div className="form-group">
                <label htmlFor="item-model" className="form-label">
                  Model <span className="optional-tag">(Optional)</span>
                </label>
                <input
                  type="text"
                  id="item-model"
                  name="model"
                  value={formData.model}
                  onChange={handleChange}
                  placeholder="e.g. AirPods Pro 2, XPS 13"
                  className="form-control"
                  maxLength={80}
                />
              </div>
              <div className="form-group">
                <label htmlFor="item-color" className="form-label">
                  Color <span className="optional-tag">(Optional)</span>
                </label>
                <input
                  type="text"
                  id="item-color"
                  name="color"
                  value={formData.color}
                  onChange={handleChange}
                  placeholder="e.g. Matte Black, Navy Blue"
                  className="form-control"
                  maxLength={60}
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="item-distinguishing" className="form-label">
                Distinguishing Features <span className="optional-tag">(Optional)</span>
              </label>
              <input
                type="text"
                id="item-distinguishing"
                name="distinguishingFeatures"
                value={formData.distinguishingFeatures}
                onChange={handleChange}
                placeholder="e.g. Scratch on top corner, campus sticker on case, keytag"
                className="form-control"
                maxLength={500}
              />
            </div>

            {/* Date Lost */}
            <div className="form-group">
              <label htmlFor="item-date" className="form-label">
                Date Lost <span className="required-star">*</span>
              </label>
              <input
                type="date"
                id="item-date"
                name="date"
                value={formData.date}
                onChange={handleChange}
                onBlur={handleBlur}
                max={new Date().toISOString().split('T')[0]}
                className={`form-control ${errors.date ? 'form-control--error' : ''}`}
                aria-invalid={!!errors.date}
                aria-describedby={errors.date ? 'item-date-error' : 'item-date-help'}
              />
              <span className="form-helper-text" id="item-date-help">
                Select the date the item was lost. Future dates are not allowed.
              </span>
              {errors.date && (
                <span className="field-error" id="item-date-error" role="alert">
                  {errors.date}
                </span>
              )}
            </div>

            {/* Description */}
            <div className="form-group">
              <div className="form-label-row">
                <label htmlFor="item-description" className="form-label">
                  Description <span className="required-star">*</span>
                </label>
                <span
                  className={`char-counter ${
                    descLength >= 10 ? 'char-counter--valid' : ''
                  }`}
                >
                  {descLength} / 10 min chars
                </span>
              </div>
              <textarea
                id="item-description"
                name="description"
                value={formData.description}
                onChange={handleChange}
                onBlur={handleBlur}
                rows="4"
                placeholder="Describe unique features, color, brand, condition, or special marks..."
                className={`form-control form-textarea ${errors.description ? 'form-control--error' : ''}`}
                aria-invalid={!!errors.description}
                aria-describedby={errors.description ? 'item-description-error' : undefined}
              ></textarea>
              {errors.description && (
                <span className="field-error" id="item-description-error" role="alert">
                  {errors.description}
                </span>
              )}
            </div>

            {/* Image Upload & Preview Container */}
            <div className="form-group">
              <label htmlFor="item-image" className="form-label">
                Item Image <span className="optional-tag">(Optional)</span>
              </label>

              {!formData.image ? (
                <div className="image-upload-wrapper">
                  <input
                    type="file"
                    id="item-image"
                    name="image"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageChange}
                    className={`form-control form-file-input ${errors.image ? 'form-control--error' : ''}`}
                    aria-invalid={!!errors.image}
                    aria-describedby={errors.image ? 'item-image-error' : 'item-image-help'}
                  />
                  <span className="form-helper-text" id="item-image-help">
                    Supported formats: JPG, PNG, WEBP (Max 5MB).
                  </span>
                  {isCompressing && (
                    <p className="image-compress-spinner">
                      ⏳ Processing and optimizing image...
                    </p>
                  )}
                </div>
              ) : (
                <div className="image-preview-card">
                  <div className="image-preview-thumbnail-wrapper">
                    <img
                      src={formData.image}
                      alt="Lost item preview"
                      className="image-preview-thumbnail"
                    />
                  </div>
                  <div className="image-preview-info">
                    <span className="image-preview-filename">{imageMeta.fileName || 'Selected Image'}</span>
                    <span className="image-preview-filesize">{imageMeta.fileSize}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearImage}
                    className="btn-remove-image"
                    title="Remove selected image"
                    aria-label="Remove selected image"
                  >
                    🗑️ Remove
                  </button>
                </div>
              )}

              {errors.image && (
                <span className="field-error" id="item-image-error" role="alert">
                  {errors.image}
                </span>
              )}

              <AiImageSuggestion
                imageFile={imageFile}
                isAuthenticated={isAuthenticated}
                onApplySuggestions={handleApplyAiSuggestions}
              />
            </div>

            {/* Action Buttons */}
            <div className="form-actions-grid">
              <button
                type="submit"
                className="btn btn-primary btn-submit"
                disabled={isCompressing || isSubmitting}
              >
                {isSubmitting ? 'Submitting Report...' : isCompressing ? 'Processing Image...' : 'Submit Lost Report'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-reset"
                onClick={handleResetForm}
                disabled={isCompressing || isSubmitting}
              >
                Reset Form
              </button>
            </div>
          </form>
        </div>
      </div>
    </main>
  );
}

export default ReportLost;
