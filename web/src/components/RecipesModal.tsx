import React, { useEffect } from 'react';
import { Bookmark, Trash2, X } from 'lucide-react';
import type { ModelSchema, RecipeItem } from '../types';
import { displayModelName } from '../catalog-helpers';
import { useI18n } from '../i18n';

const TAB_LABELS: Record<string, [string, string]> = {
  image: ['图像', 'Image'],
  video: ['视频', 'Video'],
  motion: ['动作', 'Motion'],
  audio: ['音频', 'Audio'],
  threeD: ['3D', '3D'],
};

interface RecipesModalProps {
  open: boolean;
  recipes: RecipeItem[];
  allModels?: ModelSchema[];
  onClose: () => void;
  onApply: (recipe: RecipeItem) => void;
  onDelete: (id: string) => void;
}

export const RecipesModal: React.FC<RecipesModalProps> = ({
  open,
  recipes,
  allModels = [],
  onClose,
  onApply,
  onDelete,
}) => {
  const { tr } = useI18n();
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
          <h3>{tr(`模板库 (${recipes.length})`, `Templates (${recipes.length})`)}</h3>
          <button type="button" className="icon-btn square" onClick={onClose} aria-label={tr('关闭', 'Close')}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          {recipes.map((r) => (
            <article className="recipe-item" key={r.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <h4>{r.name}</h4>
                <span className="mini-badge lime">{TAB_LABELS[r.tab] ? tr(TAB_LABELS[r.tab][0], TAB_LABELS[r.tab][1]) : r.tab}</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                <span className="mini-badge blue">{displayModelName(r.model, allModels)}</span>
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
                  <Bookmark size={12} /> {tr('套用', 'Apply')}
                </button>
                {!r.isBuiltIn && (
                  <button type="button" className="icon-btn square" onClick={() => onDelete(r.id)} title={tr('删除模板', 'Delete template')}>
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
