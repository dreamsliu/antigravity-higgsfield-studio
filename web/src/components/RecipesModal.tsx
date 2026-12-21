import React, { useEffect } from 'react';
import { Bookmark, Trash2, X } from 'lucide-react';
import type { RecipeItem } from '../types';

interface RecipesModalProps {
  open: boolean;
  recipes: RecipeItem[];
  onClose: () => void;
  onApply: (recipe: RecipeItem) => void;
  onDelete: (id: string) => void;
}

export const RecipesModal: React.FC<RecipesModalProps> = ({
  open,
  recipes,
  onClose,
  onApply,
  onDelete,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <h3>模板库 ({recipes.length})</h3>
          <button type="button" className="icon-btn square" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          {recipes.map((r) => (
            <article className="recipe-item" key={r.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <h4>{r.name}</h4>
                <span className="mini-badge lime">{r.tab}</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                <span className="mini-badge blue">{r.model}</span>
                {r.aspectRatio && <span className="mini-badge tabular">{r.aspectRatio}</span>}
              </div>
              <div className="recipe-item-prompt">{r.prompt || r.description}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginTop: 'auto', paddingTop: 4 }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ height: 28, padding: '0 11px', fontSize: 11.5 }}
                  onClick={() => {
                    onApply(r);
                    onClose();
                  }}
                >
                  <Bookmark size={12} /> 套用
                </button>
                {!r.isBuiltIn && (
                  <button type="button" className="icon-btn square" onClick={() => onDelete(r.id)} title="删除模板">
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
