import { useEffect, useId, useMemo, useRef, useState } from 'react';
import './C66PiecePicker.css';

const MAX_VISIBLE_OPTIONS = 10;
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();

function normalizeOption(option) {
  if (option && typeof option === 'object') {
    const id = String(option.id ?? option.articulo_id ?? option.codigo ?? '').trim();
    const nombre = String(option.nombre ?? option.pieza ?? option.name ?? '').trim();
    const color = String(option.color ?? '').trim();
    return { ...option, id, nombre, color, label: [nombre, color].filter(Boolean).join(' · ') || id };
  }
  const value = String(option ?? '').trim();
  return { id: value, nombre: value, color: '', label: value };
}

function optionSearchText(option) {
  return [option.label, option.id, option.nombre, option.color, option.codigo].filter(Boolean).join(' ');
}

function CloseIcon() {
  return <svg aria-hidden="true" viewBox="0 0 16 16" focusable="false"><path d="m4 4 8 8M12 4l-8 8" /></svg>;
}

export default function C66PiecePicker({ options = [], value = [], onChange }) {
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const inputId = useId();
  const listboxId = `${inputId}-listbox`;
  const legendId = `${inputId}-legend`;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [visibleLimit, setVisibleLimit] = useState(MAX_VISIBLE_OPTIONS);
  const normalizedOptions = useMemo(() => {
    const seen = new Set();
    const normalized = (Array.isArray(options) ? options : []).map(normalizeOption).filter((option) => {
      if (!option.id || seen.has(option.id)) return false;
      seen.add(option.id);
      return true;
    });
    const labelCounts = new Map();
    normalized.forEach((option) => labelCounts.set(option.label, (labelCounts.get(option.label) || 0) + 1));
    return normalized.map((option) => ({ ...option, displayLabel: labelCounts.get(option.label) > 1 ? `${option.label} · ${option.id}` : option.label }));
  }, [options]);
  const selected = useMemo(() => (Array.isArray(value) ? value.map(String).filter(Boolean) : []), [value]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const optionById = useMemo(() => new Map(normalizedOptions.map((option) => [option.id, option])), [normalizedOptions]);
  const normalizedQuery = normalize(query.trim());
  const filteredOptions = useMemo(() => {
    if (!normalizedQuery) return normalizedOptions;
    return normalizedOptions.filter((option) => normalizedQuery.split(/\s+/).every((word) => normalize(optionSearchText(option)).includes(word)));
  }, [normalizedOptions, normalizedQuery]);
  const visibleOptions = filteredOptions.slice(0, visibleLimit);

  useEffect(() => {
    const closeOnOutsidePointer = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, []);

  const emitSelection = (option) => {
    onChange?.(selectedSet.has(option.id) ? selected.filter((item) => item !== option.id) : [...selected, option.id]);
    inputRef.current?.focus();
    setQuery('');
    setVisibleLimit(MAX_VISIBLE_OPTIONS);
    setOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) => {
        if (!visibleOptions.length) return -1;
        return event.key === 'ArrowDown'
          ? (current + 1) % visibleOptions.length
          : (current <= 0 ? visibleOptions.length - 1 : current - 1);
      });
    } else if (event.key === 'Enter' && open && visibleOptions.length && (activeIndex >= 0 || normalizedQuery)) {
      event.preventDefault();
      emitSelection(visibleOptions[Math.max(0, activeIndex)]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    } else if (event.key === 'Backspace' && !query && selected.length) {
      onChange?.(selected.slice(0, -1));
    }
  };

  return (
    <fieldset className="c66-piece-picker" ref={rootRef}>
      <legend id={legendId} className="c66-piece-picker__label">Piezas y colores a contar</legend>
      <div className="c66-piece-picker__hint">Selecciona pieza y color. Puedes añadir varias variantes.</div>
      <div className="c66-piece-picker__shell">
        <div className="c66-piece-picker__selected" aria-label="Variantes seleccionadas">
          {selected.map((id) => {
            const option = optionById.get(id) || { id, label: id, displayLabel: id };
            return <span className="c66-piece-picker__chip" key={id}>
              <span>{option.displayLabel}</span>
              <button type="button" className="c66-piece-picker__remove" aria-label={`Quitar variante ${option.displayLabel}`} onClick={() => onChange?.(selected.filter((item) => item !== id))}>
                <CloseIcon />
              </button>
            </span>;
          })}
          <input
            ref={inputRef}
            id={inputId}
            className="c66-piece-picker__input"
            type="search"
            value={query}
            placeholder="Buscar pieza o color"
            autoComplete="off"
            role="combobox"
            aria-labelledby={legendId}
            aria-autocomplete="list"
            aria-controls={open ? listboxId : undefined}
            aria-expanded={open}
            aria-activedescendant={open && activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(event) => { setQuery(event.target.value); setOpen(true); setActiveIndex(-1); }}
            onKeyDown={handleKeyDown}
          />
        </div>
        {open && (
          <div className="c66-piece-picker__popover">
            <div id={listboxId} className="c66-piece-picker__options" role="listbox" aria-label="Resultados de variantes" aria-multiselectable="true">
              {visibleOptions.map((option, index) => (
                <div
                  id={`${listboxId}-option-${index}`}
                  className={`c66-piece-picker__option${selectedSet.has(option.id) ? ' is-selected' : ''}${activeIndex === index ? ' is-active' : ''}`}
                  key={option.id}
                  role="option"
                  aria-selected={selectedSet.has(option.id)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => emitSelection(option)}
                  onMouseEnter={() => setActiveIndex(index)}
                >
                  <span className="c66-piece-picker__indicator" aria-hidden="true" />
                  <span><strong>{option.displayLabel}</strong></span>
                </div>
              ))}
              {!visibleOptions.length && <p className="c66-piece-picker__empty" role="status">{normalizedOptions.length ? 'No hay variantes que coincidan.' : 'No hay variantes disponibles.'}</p>}
            </div>
            {filteredOptions.length > 0 && <>
              <p className="c66-piece-picker__count" role="status">{filteredOptions.length} {filteredOptions.length === 1 ? 'variante disponible' : 'variantes disponibles'}</p>
              {visibleOptions.length < filteredOptions.length && <button type="button" className="c66-piece-picker__more" onMouseDown={(event) => event.preventDefault()} onClick={() => setVisibleLimit((current) => Math.min(current + MAX_VISIBLE_OPTIONS, filteredOptions.length))}>Mostrar más ({filteredOptions.length - visibleOptions.length})</button>}
            </>}
          </div>
        )}
      </div>
    </fieldset>
  );
}
