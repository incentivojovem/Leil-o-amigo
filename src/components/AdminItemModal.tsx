import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Archive, Globe, Upload, X } from 'lucide-react';
import {
  createAuctionItem,
  extractFriendlyError,
  updateAuctionItem,
} from '../lib/auctionService';
import { compressImageToDataUrl, resolveAssetUrl, SAMPLE_GALLERY } from '../lib/format';
import { AUCTION_CATEGORIES, type AuctionItem } from '../types/auction';
import { LoadingOverlay } from './LoadingOverlay';

interface AdminItemModalProps {
  existingItem: AuctionItem | null;
  adminUid: string;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AdminItemModal({
  existingItem,
  adminUid,
  onClose,
  onSuccess,
}: AdminItemModalProps) {
  const [title, setTitle] = useState(existingItem?.title || '');
  const [description, setDescription] = useState(existingItem?.description || '');
  const [category, setCategory] = useState(
    existingItem?.category || AUCTION_CATEGORIES[0]
  );
  const [imageUrl, setImageUrl] = useState(existingItem?.imageUrl || '');
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | null>(null);
  const [startingPrice, setStartingPrice] = useState(
    String(existingItem?.startingPrice ?? 100)
  );
  const [minIncrement, setMinIncrement] = useState(
    String(existingItem?.minIncrement ?? 10)
  );
  const [visibility, setVisibility] = useState<'active' | 'archived'>(
    existingItem?.status === 'archived' ? 'archived' : 'active'
  );
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);

  const canChangeVisibility =
    !existingItem ||
    (existingItem.bidCount === 0 &&
      (existingItem.status === 'archived' || existingItem.status === 'active'));

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setCompressing(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setUploadedDataUrl(dataUrl);
      setImageUrl('');
    } catch (err) {
      setError(extractFriendlyError(err, 'Erro ao processar imagem.'));
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || submitting || compressing) return;
    inFlightRef.current = true;
    setError('');
    setSubmitting(true);

    try {
      if (existingItem) {
        await updateAuctionItem({
          item: existingItem,
          title,
          description,
          category,
          imageUrl,
          uploadedDataUrl,
          startingPrice: Number(startingPrice),
          minIncrement: Number(minIncrement),
          nextStatus: canChangeVisibility ? visibility : undefined,
          adminUid,
        });
        onSuccess(
          canChangeVisibility &&
            existingItem.status === 'archived' &&
            visibility === 'active'
            ? 'Item atualizado e publicado na tela Leilão.'
            : canChangeVisibility &&
              existingItem.status === 'active' &&
              visibility === 'archived'
            ? 'Item atualizado e movido para Arquivados.'
            : 'Item atualizado com sucesso.'
        );
      } else {
        await createAuctionItem({
          title,
          description,
          category,
          imageUrl,
          uploadedDataUrl,
          startingPrice: Number(startingPrice),
          minIncrement: Number(minIncrement),
          initialStatus: visibility,
          adminUid,
        });
        onSuccess(
          visibility === 'archived'
            ? 'Item salvo como arquivado. Publique ou exclua quando quiser na aba Itens.'
            : 'Novo item publicado no leilão.'
        );
      }
    } catch (err) {
      setError(extractFriendlyError(err, 'Não foi possível salvar o item.'));
      setSubmitting(false);
      inFlightRef.current = false;
    }
  };

  const previewSrc = uploadedDataUrl || resolveAssetUrl(imageUrl);
  const priceLocked = Boolean(existingItem && existingItem.bidCount > 0);

  return (
    <>
      <LoadingOverlay
        visible={submitting || compressing}
        message={compressing ? 'Processando foto...' : 'Salvando item...'}
      />
      <div
        className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-form-title"
      >
      <div className="w-full sm:max-w-xl max-h-[92vh] bg-white sm:rounded-2xl rounded-t-2xl border border-[#E2E8F0] flex flex-col overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] shrink-0">
          <h2
            id="item-form-title"
            className="font-display text-lg font-bold text-[#0F172A]"
          >
            {existingItem ? 'Editar item' : 'Novo item do leilão'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-[#0F172A] mb-1.5">
                Título do item
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Fone Bluetooth Premium"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#0F172A] mb-1.5">
                Categoria
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
              >
                {AUCTION_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Valor inicial
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step={1}
                  disabled={priceLocked}
                  value={startingPrice}
                  onChange={(e) => setStartingPrice(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-[#F8FAFC] disabled:bg-[#E2E8F0]/50 border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Incremento
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step={1}
                  value={minIncrement}
                  onChange={(e) => setMinIncrement(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
            </div>

            {priceLocked && (
              <p className="sm:col-span-2 text-xs text-[#64748B]">
                O valor inicial fica bloqueado após o item receber o primeiro lance.
              </p>
            )}

            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-[#0F172A] mb-1.5">
                Descrição
              </label>
              <textarea
                required
                minLength={5}
                maxLength={1500}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descreva o estado do item, detalhes e o que está incluso."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB] resize-none"
              />
            </div>

            <div className="sm:col-span-2 space-y-3">
              <label className="block text-sm font-medium text-[#0F172A]">
                Foto do item
              </label>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <label className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-sm font-medium text-[#0F172A] bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#CBD5E1] rounded-xl cursor-pointer whitespace-nowrap shrink-0">
                  <Upload className="w-4 h-4" />
                  {compressing ? 'Comprimindo...' : 'Enviar foto'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleFileChange(e)}
                    className="hidden"
                  />
                </label>

                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => {
                    setImageUrl(e.target.value);
                    setUploadedDataUrl(null);
                  }}
                  placeholder="Ou cole a URL da imagem (https://...)"
                  className="flex-1 min-h-[42px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>

              <div className="grid grid-cols-4 gap-2">
                {SAMPLE_GALLERY.map((sample) => (
                  <button
                    key={sample.url}
                    type="button"
                    onClick={() => {
                      setImageUrl(sample.url);
                      setUploadedDataUrl(null);
                    }}
                    className={`aspect-[4/3] rounded-xl overflow-hidden border-2 transition-colors cursor-pointer ${
                      imageUrl === sample.url && !uploadedDataUrl
                        ? 'border-[#2563EB]'
                        : 'border-transparent hover:border-[#CBD5E1]'
                    }`}
                    title={sample.label}
                  >
                    <img
                      src={resolveAssetUrl(sample.url)}
                      alt={sample.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>

              {previewSrc && (
                <div className="flex items-center gap-3 pt-1">
                  <img
                    src={previewSrc}
                    alt="Prévia do item"
                    referrerPolicy="no-referrer"
                    className="w-20 h-15 object-cover rounded-xl border border-[#E2E8F0]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setImageUrl('');
                      setUploadedDataUrl(null);
                    }}
                    className="text-xs text-[#E11D48] hover:underline cursor-pointer"
                  >
                    Remover foto selecionada
                  </button>
                </div>
              )}
            </div>
            {canChangeVisibility && (
              <div className="sm:col-span-2 space-y-2">
                <label className="block text-sm font-medium text-[#0F172A]">
                  Visibilidade na tela Leilão
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setVisibility('active')}
                    aria-pressed={visibility === 'active'}
                    className={`flex items-start gap-3 p-3.5 text-left rounded-xl border-2 transition-colors cursor-pointer ${
                      visibility === 'active'
                        ? 'border-[#2563EB] bg-[#EFF6FF]'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <Globe
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        visibility === 'active' ? 'text-[#2563EB]' : 'text-[#64748B]'
                      }`}
                    />
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A]">
                        Público
                      </p>
                      <p className="text-xs text-[#475569] mt-0.5 leading-snug">
                        Exibido na tela Leilão para receber lances.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVisibility('archived')}
                    aria-pressed={visibility === 'archived'}
                    className={`flex items-start gap-3 p-3.5 text-left rounded-xl border-2 transition-colors cursor-pointer ${
                      visibility === 'archived'
                        ? 'border-[#D97706] bg-[#FFFBEB]'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <Archive
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        visibility === 'archived' ? 'text-[#B45309]' : 'text-[#64748B]'
                      }`}
                    />
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A]">
                        Arquivado
                      </p>
                      <p className="text-xs text-[#475569] mt-0.5 leading-snug">
                        Fica só no Admin até publicar ou excluir.
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="text-sm text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-4 py-3"
            >
              {error}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 min-h-[44px] text-sm font-medium border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-xl cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || compressing}
              className={`flex-1 min-h-[44px] text-sm font-semibold text-white disabled:opacity-50 rounded-xl cursor-pointer ${
                !existingItem && visibility === 'archived'
                  ? 'bg-[#D97706] hover:bg-[#B45309]'
                  : 'bg-[#2563EB] hover:bg-[#1D4ED8]'
              }`}
            >
              {submitting
                ? 'Salvando...'
                : existingItem
                ? 'Salvar alterações'
                : visibility === 'archived'
                ? 'Salvar arquivado'
                : 'Publicar item'}
            </button>
          </div>
        </form>
      </div>
      </div>
    </>
  );
}
