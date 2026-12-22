import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(async () => undefined), isPending: false });
  return { actions: { crop: m(), date: m(), replace: m(), remove: m(), restore: m() }, photos: [] as unknown[], deleted: [] as unknown[] };
});
vi.mock("@/hooks/useBodyAssessments", () => ({
  useProgressPhotos: () => ({ data: h.photos, isLoading: false, isError: false, refetch: vi.fn() }),
  useDeletedProgressPhotos: () => ({ data: h.deleted }),
  useSetProgressPhotoPose: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUploadProgressPhoto: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useProgressPhotoActions: () => h.actions,
}));

const { PhotosSection } = await import("./PhotosSection");
const photo = (id: string, taken_at: string, extra = {}) => ({ id, patient_id: "p", storage_path: `p/${id}.jpg`, taken_at, pose: "front", display_url: `blob:${id}`, ...extra });
const menu = () => userEvent.click(screen.getAllByRole("button", { name: /Opções da foto/ })[0]);

beforeEach(() => {
  h.photos = [photo("a", "2026-09-01T15:00:00Z")];
  h.deleted = [];
  for (const a of Object.values(h.actions)) {
    a.mutate.mockClear();
    a.mutateAsync.mockClear();
  }
});

describe("PhotosSection — menu de cada foto", () => {
  it("tem enquadrar, trocar, alterar data e apagar", async () => {
    render(<PhotosSection patientId="p" />);
    await menu();
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent?.trim())).toEqual(["Editar enquadramento", "Trocar arquivo", "Alterar data", "Apagar"]);
  });

  it("apagar pede confirmação antes", async () => {
    render(<PhotosSection patientId="p" />);
    await menu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Apagar" }));
    expect(h.actions.remove.mutateAsync).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Apagar" }));
    await waitFor(() => expect(h.actions.remove.mutateAsync).toHaveBeenCalledWith("a"));
  });

  it("data futura não é enviada; data válida é", async () => {
    render(<PhotosSection patientId="p" />);
    await menu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Alterar data" }));
    const day = screen.getByLabelText("Data da foto");
    fireEvent.change(day, { target: { value: "2999-01-01" } });
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("alert").textContent).toMatch(/futuro/);
    expect(h.actions.date.mutateAsync).not.toHaveBeenCalled();
    fireEvent.change(day, { target: { value: "2026-08-02" } });
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.actions.date.mutateAsync).toHaveBeenCalledWith({ photoId: "a", takenOn: "2026-08-02" }));
  });

  it("enquadra pelo teclado e grava; a foto inteira grava nulo", { timeout: 30_000 }, async () => {
    render(<PhotosSection patientId="p" />);
    const open = async () => {
      await menu();
      await userEvent.click(screen.getByRole("menuitem", { name: "Editar enquadramento" }));
      const img = screen.getByAltText("Prévia do enquadramento");
      Object.defineProperties(img, { naturalWidth: { value: 900, configurable: true }, naturalHeight: { value: 1200, configurable: true } });
      fireEvent.load(img);
    };
    await open();
    const box = screen.getByTestId("frame-editor");
    for (let i = 0; i < 10; i++) fireEvent.keyDown(box, { key: "+" });
    fireEvent.keyDown(box, { key: "ArrowLeft" });
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.actions.crop.mutateAsync).toHaveBeenCalledWith({ photoId: "a", crop: { x: 0.515, y: 0.5, zoom: 2 } }));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.actions.crop.mutateAsync).toHaveBeenLastCalledWith({ photoId: "a", crop: null }));
  });

  it("trocar arquivo recusa o que não é imagem", async () => {
    render(<PhotosSection patientId="p" />);
    const input = screen.getByTestId("replace-a");
    fireEvent.change(input, { target: { files: [new File(["x"], "x.pdf", { type: "application/pdf" })] } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/Formato não suportado/);
    const jpg = new File(["x"], "n.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [jpg] } });
    await waitFor(() => expect(h.actions.replace.mutateAsync).toHaveBeenCalledWith({ photoId: "a", file: jpg }));
  });

  it("apagadas ficam fora da galeria e podem ser restauradas", async () => {
    h.deleted = [photo("z", "2026-07-01T15:00:00Z")];
    render(<PhotosSection patientId="p" />);
    expect(screen.queryByAltText(/Foto apagada/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Fotos apagadas (1)" }));
    await userEvent.click(screen.getByRole("button", { name: /Restaurar foto de/ }));
    expect(h.actions.restore.mutate).toHaveBeenCalledWith("z", expect.anything());
  });
});
