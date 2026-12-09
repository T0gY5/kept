import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import Auth from "../src/components/Auth";
import Gallery from "../src/components/Gallery";

const mockFrom = vi.fn();
const mockStorageFrom = vi.fn();
const mockSignInWithOtp = vi.fn();

vi.mock("../src/supabaseClient", () => ({
  supabase: {
    auth: {
      signInWithOtp: (...args) => mockSignInWithOtp(...args),
    },
    from: (...args) => mockFrom(...args),
    storage: {
      from: (...args) => mockStorageFrom(...args),
    },
  },
}));

const samplePhotos = [
  {
    id: "1",
    storage_path: "user-1/1.jpg",
    caption: "sunset.jpg",
    description: "Закат над морем",
    tags: ["закат", "море"],
    user_id: "user-1",
    url: "https://example.com/1.jpg",
    uploader: "Тоғжан",
    passcode: "1234",
  },
  {
    id: "2",
    storage_path: "user-1/2.jpg",
    caption: "city.jpg",
    description: "Ночной город",
    tags: ["город", "ночь"],
    user_id: "user-1",
    url: "https://example.com/2.jpg",
    uploader: "Тоғжан",
    passcode: "1234",
  },
];

const session = { user: { id: "user-1" } };
const profile = { username: "Тоғжан" };

function setupGalleryMocks(photosData = samplePhotos) {
  mockFrom.mockImplementation((table) => {
    if (table === "photos") {
      return {
        select: () => ({
          order: () => Promise.resolve({ data: photosData, error: null }),
        }),
        update: () => ({
          eq: () => Promise.resolve({ error: null }),
        }),
        delete: () => ({
          eq: () => ({
            select: () => Promise.resolve({ data: [{ id: "1" }], error: null }),
          }),
        }),
      };
    }
    return {};
  });

  mockStorageFrom.mockReturnValue({
    createSignedUrl: () =>
      Promise.resolve({ data: { signedUrl: "https://example.com/photo.jpg" } }),
    remove: () => Promise.resolve({ error: null }),
  });
}

describe("11 автотестов регрессии для галереи", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupGalleryMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("1. Отправляет ссылку для входа при валидном email", async () => {
    mockSignInWithOtp.mockResolvedValue({ error: null });
    render(<Auth />);

    fireEvent.change(screen.getByPlaceholderText("Введите ваш email"), {
      target: { value: "test.user@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Войти в галерею/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Ссылка для входа отправлена на вашу почту!/i)
      ).toBeInTheDocument();
    });
  });

  it("2. Показывает ошибку при неудачной отправке ссылки", async () => {
    mockSignInWithOtp.mockResolvedValue({ error: { message: "Invalid email" } });
    render(<Auth />);

    fireEvent.change(screen.getByPlaceholderText("Введите ваш email"), {
      target: { value: "wrong@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Войти в галерею/i }));

    await waitFor(() => {
      expect(screen.getByText(/Ошибка входа/i)).toBeInTheDocument();
    });
  });

  it("3. Фильтрует фото по тегу", async () => {
    render(<Gallery session={session} profile={profile} />);
    await screen.findByAltText("Закат над морем");

    const searchInput = screen.getByPlaceholderText(/Поиск по тегам/i);
    fireEvent.change(searchInput, { target: { value: "город" } });

    expect(screen.getByAltText("Ночной город")).toBeInTheDocument();
    expect(screen.queryByAltText("Закат над морем")).not.toBeInTheDocument();
  });

  it("4. Находит фото по слову из описания", async () => {
    render(<Gallery session={session} profile={profile} />);
    await screen.findByAltText("Закат над морем");

    const searchInput = screen.getByPlaceholderText(/Поиск по тегам/i);
    fireEvent.change(searchInput, { target: { value: "море" } });

    expect(screen.getByAltText("Закат над морем")).toBeInTheDocument();
    expect(screen.queryByAltText("Ночной город")).not.toBeInTheDocument();
  });

  it("5. Показывает сообщение, если ничего не найдено", async () => {
    render(<Gallery session={session} profile={profile} />);
    await screen.findByAltText("Закат над морем");

    const searchInput = screen.getByPlaceholderText(/Поиск по тегам/i);
    fireEvent.change(searchInput, { target: { value: "несуществующий_тег" } });

    expect(
      screen.getByText(/По запросу «несуществующий_тег» ничего не найдено/i)
    ).toBeInTheDocument();
  });

  it("6. Добавляет новый тег вручную через prompt", async () => {
    vi.stubGlobal("prompt", vi.fn(() => "лето"));
    render(<Gallery session={session} profile={profile} />);

    const firstPhoto = await screen.findByAltText("Закат над морем");
    fireEvent.click(firstPhoto.closest(".photo-item"));

    fireEvent.click(screen.getByRole("button", { name: "+ тег" }));

    await waitFor(() => {
      expect(screen.getAllByText("лето").length).toBeGreaterThan(0);
    });
  });

  it("7. Удаляет тег по нажатию на крестик", async () => {
    render(<Gallery session={session} profile={profile} />);

    const firstPhoto = await screen.findByAltText("Закат над морем");
    fireEvent.click(firstPhoto.closest(".photo-item"));

    fireEvent.click(screen.getByRole("button", { name: "Удалить тег закат" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Удалить тег закат" })
      ).not.toBeInTheDocument();
    });
  });

  it("8. Переключает на следующее фото по кнопке вперёд", async () => {
    render(<Gallery session={session} profile={profile} />);

    const firstPhoto = await screen.findByAltText("Закат над морем");
    fireEvent.click(firstPhoto.closest(".photo-item"));

    fireEvent.click(screen.getByRole("button", { name: "Next Photo" }));
    expect(screen.getByText(/2\s*\/\s*2/)).toBeInTheDocument();
  });

  it("9. Переключает на предыдущее фото по кнопке назад", async () => {
    render(<Gallery session={session} profile={profile} />);

    const firstPhoto = await screen.findByAltText("Закат над морем");
    fireEvent.click(firstPhoto.closest(".photo-item"));

    fireEvent.click(screen.getByRole("button", { name: "Previous Photo" }));
    expect(screen.getByText(/2\s*\/\s*2/)).toBeInTheDocument();
  });

  it("10. Удаляет фото после подтверждения", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    render(<Gallery session={session} profile={profile} />);

    const firstPhoto = await screen.findByAltText("Закат над морем");
    fireEvent.click(firstPhoto.closest(".photo-item"));

    fireEvent.click(screen.getByRole("button", { name: "Удалить фото" }));

    await waitFor(() => {
      expect(screen.queryByAltText("Закат над морем")).not.toBeInTheDocument();
    });
  });

  it("11. Очищает строку поиска по кнопке «Сбросить поиск»", async () => {
    render(<Gallery session={session} profile={profile} />);
    await screen.findByAltText("Закат над морем");

    const searchInput = screen.getByPlaceholderText(/Поиск по тегам/i);
    fireEvent.change(searchInput, { target: { value: "город" } });
    expect(searchInput.value).toBe("город");

    fireEvent.click(screen.getByRole("button", { name: "Сбросить поиск" }));
    expect(searchInput.value).toBe("");
  });
});