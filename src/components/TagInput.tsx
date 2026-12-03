import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';

interface TagInputProps {
  id: string;
  label: string;
  helperText: string;
  placeholder: string;
  values: string[];
  onChange: (next: string[]) => void;
  suggestions: string[];
  maxItems?: number;
}

export const TagInput: React.FC<TagInputProps> = ({
  id,
  label,
  helperText,
  placeholder,
  values,
  onChange,
  suggestions,
  maxItems = 25,
}) => {
  const [draft, setDraft] = useState('');

  const addValue = (raw: string) => {
    const cleaned = raw.trim().slice(0, 60);
    if (!cleaned) return;
    if (values.length >= maxItems) return;
    const exists = values.some((v) => v.toLowerCase() === cleaned.toLowerCase());
    if (!exists) {
      onChange([...values, cleaned]);
    }
    setDraft('');
  };

  const removeValue = (target: string) => {
    onChange(values.filter((v) => v !== target));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addValue(draft);
    } else if (e.key === 'Backspace' && !draft && values.length > 0) {
      removeValue(values[values.length - 1]);
    }
  };

  const availableSuggestions = suggestions.filter(
    (s) => !values.some((v) => v.toLowerCase() === s.toLowerCase())
  );

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 mb-1.5">
        <label htmlFor={id} className="block text-sm font-semibold text-slate-900">
          {label}
        </label>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {values.length}/{maxItems}
        </span>
      </div>
      <p className="text-xs text-slate-500 mb-3">{helperText}</p>

      <div className="flex gap-2 mb-3">
        <input
          id={id}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
        />
        <button
          type="button"
          onClick={() => addValue(draft)}
          disabled={!draft.trim() || values.length >= maxItems}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Add
        </button>
      </div>

      {values.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {values.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => removeValue(item)}
              aria-label={`Remove ${item}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-red-50 hover:text-red-700 border border-slate-200 hover:border-red-200 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <span>{item}</span>
              <X className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      {availableSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-xs text-slate-500 mr-1">Quick add:</span>
          {availableSuggestions.slice(0, 8).map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => addValue(suggestion)}
              disabled={values.length >= maxItems}
              className="px-2.5 py-1 text-xs text-slate-600 hover:text-blue-700 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              + {suggestion}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
