export type KinoMediaType = 'all' | 'movie' | 'tv';

export type KinoGenreId =
  | 'action'
  | 'adventure'
  | 'scifi'
  | 'fantasy'
  | 'thriller'
  | 'crime'
  | 'comedy'
  | 'drama'
  | 'horror'
  | 'animation'
  | 'documentary'
  | 'history'
  | 'romance';

export type KinoMoodId =
  | 'drive'
  | 'think'
  | 'light'
  | 'atmospheric'
  | 'suspense'
  | 'heartfelt';

export type KinoEraId = 'any' | 'new' | '2020s' | '2010s' | 'classic';
export type KinoDurationId = 'any' | 'under100' | 'under120' | 'over120';
export type KinoSortBy = 'shuffle' | 'rating' | 'newest';

export interface KinoDeckConfig {
  type: KinoMediaType;
  genres: KinoGenreId[];
  moods: KinoMoodId[];
  minRating: number; // 0 = any, 6.5, 7.0, 7.5, 8.0
  yearFrom: number | null;
  yearTo: number | null;
  minDuration: number | null;
  maxDuration: number | null;
  sortBy: KinoSortBy;
}

export const DEFAULT_KINO_CONFIG: KinoDeckConfig = {
  type: 'all',
  genres: [],
  moods: [],
  minRating: 0,
  yearFrom: null,
  yearTo: null,
  minDuration: null,
  maxDuration: null,
  sortBy: 'shuffle',
};

export interface KinoItem {
  id: string;
  mediaType: 'movie' | 'tv';
  title: string;
  year: number;
  rating: number;
  durationMin: number | null;
  genres: string[];
  genreIds: KinoGenreId[];
  moods: KinoMoodId[];
  overview: string;
  posterUrl: string;
}

export const KINO_GENRES: Array<{
  id: KinoGenreId;
  label: string;
  tmdbMovieIds: number[];
  tmdbTvIds: number[];
}> = [
  { id: 'action', label: 'Экшен', tmdbMovieIds: [28], tmdbTvIds: [10759] },
  { id: 'adventure', label: 'Приключения', tmdbMovieIds: [12], tmdbTvIds: [10759] },
  { id: 'scifi', label: 'Фантастика', tmdbMovieIds: [878], tmdbTvIds: [10765] },
  { id: 'fantasy', label: 'Фэнтези', tmdbMovieIds: [14], tmdbTvIds: [10765] },
  { id: 'thriller', label: 'Триллер', tmdbMovieIds: [53], tmdbTvIds: [9648] },
  { id: 'crime', label: 'Детектив / Криминал', tmdbMovieIds: [80, 9648], tmdbTvIds: [80, 9648] },
  { id: 'comedy', label: 'Комедия', tmdbMovieIds: [35], tmdbTvIds: [35] },
  { id: 'drama', label: 'Драма', tmdbMovieIds: [18], tmdbTvIds: [18] },
  { id: 'horror', label: 'Ужасы / Мистика', tmdbMovieIds: [27], tmdbTvIds: [9648] },
  { id: 'animation', label: 'Анимация / Аниме', tmdbMovieIds: [16], tmdbTvIds: [16] },
  { id: 'documentary', label: 'Документальное', tmdbMovieIds: [99], tmdbTvIds: [99] },
  { id: 'history', label: 'Биография / История', tmdbMovieIds: [36], tmdbTvIds: [99] },
  { id: 'romance', label: 'Мелодрама', tmdbMovieIds: [10749], tmdbTvIds: [10749] },
];

export const KINO_MOODS: Array<{
  id: KinoMoodId;
  label: string;
  emoji: string;
  fallbackGenres: KinoGenreId[];
}> = [
  { id: 'drive', label: 'Драйв и адреналин', emoji: '🔥', fallbackGenres: ['action', 'adventure'] },
  { id: 'think', label: 'Подумать / Сюжет', emoji: '🧠', fallbackGenres: ['scifi', 'crime', 'drama'] },
  { id: 'light', label: 'Лёгкое / Посмеяться', emoji: '😂', fallbackGenres: ['comedy', 'animation'] },
  { id: 'atmospheric', label: 'Атмосферное', emoji: '🌙', fallbackGenres: ['scifi', 'fantasy', 'horror'] },
  { id: 'suspense', label: 'Напряжение / Саспенс', emoji: '⚡', fallbackGenres: ['thriller', 'horror', 'crime'] },
  { id: 'heartfelt', label: 'Душевное / Вдохновляющее', emoji: '❤️', fallbackGenres: ['drama', 'romance', 'documentary'] },
];

export const KINO_ERAS: Array<{
  id: KinoEraId;
  label: string;
  yearFrom: number | null;
  yearTo: number | null;
}> = [
  { id: 'any', label: 'Любые', yearFrom: null, yearTo: null },
  { id: 'new', label: 'Новинки (2024–2026)', yearFrom: 2024, yearTo: 2026 },
  { id: '2020s', label: '2020-е', yearFrom: 2020, yearTo: 2026 },
  { id: '2010s', label: '2010-е', yearFrom: 2010, yearTo: 2019 },
  { id: 'classic', label: 'Классика (< 2010)', yearFrom: null, yearTo: 2009 },
];

export const KINO_DURATIONS: Array<{
  id: KinoDurationId;
  label: string;
  minDuration: number | null;
  maxDuration: number | null;
}> = [
  { id: 'any', label: 'Любая', minDuration: null, maxDuration: null },
  { id: 'under100', label: 'До 100 мин', minDuration: null, maxDuration: 100 },
  { id: 'under120', label: 'До 2 часов', minDuration: null, maxDuration: 120 },
  { id: 'over120', label: '2+ часа', minDuration: 121, maxDuration: null },
];

export const KINO_RATINGS = [0, 6.5, 7.0, 7.5, 8.0] as const;

export const TMDB_GENRE_RU: Record<number, string> = {
  28: 'Экшен',
  12: 'Приключения',
  16: 'Анимация',
  35: 'Комедия',
  80: 'Криминал',
  99: 'Документальное',
  18: 'Драма',
  10751: 'Семейный',
  14: 'Фэнтези',
  36: 'История',
  27: 'Ужасы',
  10402: 'Музыка',
  9648: 'Детектив',
  10749: 'Мелодрама',
  878: 'Фантастика',
  53: 'Триллер',
  10752: 'Военный',
  37: 'Вестерн',
  10759: 'Экшен и приключения',
  10765: 'Фантастика и фэнтези',
};

export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function deterministicShuffle<T>(items: T[], seed: string): T[] {
  const arr = [...items];
  let a = hashSeed(seed || 'kinomatch');
  const nextRand = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const P = (path: string) => `https://image.tmdb.org/t/p/w500${path}`;

/**
 * Rich built-in catalog (84 movies & series across all 13 genres, 6 moods, and eras incl. 2024–2026)
 */
export const FALLBACK_KINO_CATALOG: KinoItem[] = [
  // 2024–2026 New Releases
  { id: 'm-693134', mediaType: 'movie', title: 'Дюна: Часть вторая', year: 2024, rating: 8.2, durationMin: 166, genres: ['Фантастика', 'Приключения', 'Экшен'], genreIds: ['scifi', 'adventure', 'action'], moods: ['drive', 'atmospheric', 'think'], overview: 'Пол Атрейдес объединяется с фрименами, чтобы отомстить заговорщикам и определить судьбу Арракиса.', posterUrl: P('/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg') },
  { id: 'm-1184918', mediaType: 'movie', title: 'Дикий робот', year: 2024, rating: 8.4, durationMin: 102, genres: ['Анимация', 'Фантастика', 'Приключения'], genreIds: ['animation', 'scifi', 'adventure'], moods: ['heartfelt', 'light', 'atmospheric'], overview: 'После кораблекрушения робот Роз оказывается на необитаемом острове и становится приёмной мамой для гусёнка.', posterUrl: P('/wTnV3PCVW5O92JMrFvvrRcV39RU.jpg') },
  { id: 'm-1022789', mediaType: 'movie', title: 'Головоломка 2', year: 2024, rating: 7.6, durationMin: 96, genres: ['Анимация', 'Комедия'], genreIds: ['animation', 'comedy'], moods: ['light', 'heartfelt'], overview: 'В голове повзрослевшей Райли появляются новые эмоции во главе с Тревожностью.', posterUrl: P('/vpnVM9B6NMmQpWeZvzLvDESb2QY.jpg') },
  { id: 'm-933260', mediaType: 'movie', title: 'Субстанция', year: 2024, rating: 7.3, durationMin: 141, genres: ['Ужасы', 'Фантастика', 'Триллер'], genreIds: ['horror', 'scifi', 'thriller'], moods: ['suspense', 'atmospheric', 'think'], overview: 'Угасающая звезда пробует загадочный препарат, обещающий создать её более молодую и идеальную версию.', posterUrl: P('/lqoMzCcZYEFK729d6qzt349fB4o.jpg') },
  { id: 'm-974576', mediaType: 'movie', title: 'Конклав', year: 2024, rating: 7.2, durationMin: 120, genres: ['Триллер', 'Детектив', 'Драма'], genreIds: ['thriller', 'crime', 'drama'], moods: ['think', 'suspense', 'atmospheric'], overview: 'За закрытыми дверями Ватикана кардинал раскрывает опасный заговор во время выборов нового Папы.', posterUrl: P('/m5x8D0bZ3eKqIVWZ5y7TnZ2oTVg.jpg') },
  { id: 'm-1064213', mediaType: 'movie', title: 'Анора', year: 2024, rating: 7.1, durationMin: 139, genres: ['Драма', 'Комедия', 'Мелодрама'], genreIds: ['drama', 'comedy', 'romance'], moods: ['drive', 'light', 'heartfelt'], overview: 'Стремительный роман молодой танцовщицы из Бруклина и сына олигарха оборачивается хаосом.', posterUrl: P('/7MrgIUeq0DD2iF7GR6wqJfYZNeC.jpg') },
  { id: 'm-426063', mediaType: 'movie', title: 'Носферату', year: 2024, rating: 6.7, durationMin: 132, genres: ['Ужасы', 'Фэнтези', 'Драма'], genreIds: ['horror', 'fantasy', 'drama'], moods: ['atmospheric', 'suspense'], overview: 'Готическая история об одержимости между молодой девушкой и древним трансильванским вампиром.', posterUrl: P('/5qGIxdEO841C0tdY8vOdLoRVrr0.jpg') },
  { id: 'm-558449', mediaType: 'movie', title: 'Гладиатор 2', year: 2024, rating: 6.7, durationMin: 148, genres: ['Экшен', 'Приключения', 'История'], genreIds: ['action', 'adventure', 'history'], moods: ['drive', 'atmospheric'], overview: 'Спустя годы после гибели Максимуса Луций выходит на арену Колизея, чтобы вернуть Риму честь.', posterUrl: P('/2cxhvwyEwRlysAmRH4iodkvo0z5.jpg') },
  { id: 'm-786892', mediaType: 'movie', title: 'Фуриоса: Хроники Безумного Макса', year: 2024, rating: 7.5, durationMin: 148, genres: ['Экшен', 'Приключения', 'Фантастика'], genreIds: ['action', 'adventure', 'scifi'], moods: ['drive', 'atmospheric'], overview: 'История становления бесстрашной воительницы Фуриосы в беспощадной Пустоши.', posterUrl: P('/iADOJ8Zymht2JPMoy3R7xceZprc.jpg') },
  { id: 'm-1084199', mediaType: 'movie', title: 'Компаньон', year: 2025, rating: 7.1, durationMin: 97, genres: ['Триллер', 'Фантастика', 'Комедия'], genreIds: ['thriller', 'scifi', 'comedy'], moods: ['suspense', 'light', 'think'], overview: 'Уикенд друзей в загородном доме у озера принимает неожиданный и опасный оборот.', posterUrl: P('/oCoTgC3UyWGfyQ9thE10ulWR7bn.jpg') },
  { id: 'm-696506', mediaType: 'movie', title: 'Микки 17', year: 2025, rating: 6.9, durationMin: 137, genres: ['Фантастика', 'Комедия', 'Приключения'], genreIds: ['scifi', 'comedy', 'adventure'], moods: ['think', 'light', 'atmospheric'], overview: 'Сотрудник-«расходник» в космической колонии случайно сталкивается со своим собственным новым клоном.', posterUrl: P('/edKpE9B5qN3e559OuMCLZdW1iBZ.jpg') },
  { id: 'tv-126308', mediaType: 'tv', title: 'Сёгун', year: 2024, rating: 8.5, durationMin: 60, genres: ['Драма', 'История', 'Приключения'], genreIds: ['drama', 'history', 'adventure'], moods: ['atmospheric', 'think', 'suspense'], overview: 'Английский штурман попадает в Японию 1600 года в разгар борьбы самурайских кланов за власть.', posterUrl: P('/7O4iVfOMQmdCSxhOg1WnzG1AgYT.jpg') },
  { id: 'tv-106379', mediaType: 'tv', title: 'Фоллаут', year: 2024, rating: 8.3, durationMin: 58, genres: ['Фантастика', 'Экшен', 'Приключения'], genreIds: ['scifi', 'action', 'adventure'], moods: ['drive', 'light', 'atmospheric'], overview: 'Жительница подземного убежища выходит на поверхность постапокалиптического Лос-Анджелеса.', posterUrl: P('/AnsSKR9LuK0T9bAOcPVA3PUvyWj.jpg') },
  { id: 'tv-194764', mediaType: 'tv', title: 'Пингвин', year: 2024, rating: 8.5, durationMin: 55, genres: ['Криминал', 'Драма', 'Триллер'], genreIds: ['crime', 'drama', 'thriller'], moods: ['suspense', 'atmospheric', 'think'], overview: 'Освальд Кобб борется за власть в преступном подполье Готэма после событий «Бэтмена».', posterUrl: P('/vOWcqC4oDQws1doDWLO7d3dh5qc.jpg') },

  // Sci-Fi & Fantasy
  { id: 'm-157336', mediaType: 'movie', title: 'Интерстеллар', year: 2014, rating: 8.4, durationMin: 169, genres: ['Фантастика', 'Драма', 'Приключения'], genreIds: ['scifi', 'drama', 'adventure'], moods: ['think', 'atmospheric', 'heartfelt'], overview: 'Группа исследователей отправляется через червоточину в поисках нового дома для человечества.', posterUrl: P('/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg') },
  { id: 'm-27205', mediaType: 'movie', title: 'Начало', year: 2010, rating: 8.4, durationMin: 148, genres: ['Фантастика', 'Триллер', 'Экшен'], genreIds: ['scifi', 'thriller', 'action'], moods: ['think', 'drive', 'suspense'], overview: 'Мастер промышленного шпионажа проникает в подсознание через сны, но получает задачу внедрить идею.', posterUrl: P('/ljsZTbVsrQSqZgWeep2B1QiDKuh.jpg') },
  { id: 'm-438631', mediaType: 'movie', title: 'Дюна', year: 2021, rating: 7.8, durationMin: 155, genres: ['Фантастика', 'Приключения'], genreIds: ['scifi', 'adventure'], moods: ['atmospheric', 'think'], overview: 'Наследник благородного дома отправляется на самую опасную пустынную планету Вселенной.', posterUrl: P('/d5NXSklXo0qyIYkgV94XAgMIckC.jpg') },
  { id: 'm-335984', mediaType: 'movie', title: 'Бегущий по лезвию 2049', year: 2017, rating: 7.6, durationMin: 164, genres: ['Фантастика', 'Драма', 'Детектив'], genreIds: ['scifi', 'drama', 'crime'], moods: ['atmospheric', 'think'], overview: 'Офицер полиции раскрывает давнюю тайну, способную погрузить остатки общества в хаос.', posterUrl: P('/gajva2L0rPYkEWjzgFlBXCAVBE5.jpg') },
  { id: 'm-329865', mediaType: 'movie', title: 'Прибытие', year: 2016, rating: 7.6, durationMin: 116, genres: ['Фантастика', 'Драма'], genreIds: ['scifi', 'drama'], moods: ['think', 'atmospheric', 'heartfelt'], overview: 'Лингвист пытается расшифровать язык инопланетян, чьи корабли появились в двенадцати точках Земли.', posterUrl: P('/x2FJsf1ElAgr63Y3PNPtJrcmpoe.jpg') },
  { id: 'm-286217', mediaType: 'movie', title: 'Марсианин', year: 2015, rating: 7.7, durationMin: 141, genres: ['Фантастика', 'Приключения', 'Комедия'], genreIds: ['scifi', 'adventure', 'comedy'], moods: ['light', 'think', 'heartfelt'], overview: 'Астронавт остаётся один на Марсе и с помощью науки и юмора борется за выживание.', posterUrl: P('/5BHuvQ6p9kfc091Z8RiFNhCwL4b.jpg') },
  { id: 'm-264660', mediaType: 'movie', title: 'Из машины', year: 2014, rating: 7.6, durationMin: 108, genres: ['Фантастика', 'Триллер'], genreIds: ['scifi', 'thriller'], moods: ['think', 'suspense', 'atmospheric'], overview: 'Молодой программист проводит тест Тьюринга для загадочного человекоподобного ИИ.', posterUrl: P('/dmJW8IAKHKxFNiUnoDR7JfsK7Rp.jpg') },
  { id: 'm-603', mediaType: 'movie', title: 'Матрица', year: 1999, rating: 8.2, durationMin: 136, genres: ['Фантастика', 'Экшен'], genreIds: ['scifi', 'action'], moods: ['drive', 'think', 'atmospheric'], overview: 'Хакер Нео узнаёт, что привычный мир — лишь компьютерная симуляция, созданная машинами.', posterUrl: P('/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg') },
  { id: 'm-545611', mediaType: 'movie', title: 'Всё везде и сразу', year: 2022, rating: 7.8, durationMin: 139, genres: ['Фантастика', 'Комедия', 'Экшен'], genreIds: ['scifi', 'comedy', 'action'], moods: ['drive', 'light', 'heartfelt'], overview: 'Владелица прачечной неожиданно оказывается единственной, кто способен спасти мультивселенную.', posterUrl: P('/w3LxiVYdWWRvEVdn5RYq6jIqkb1.jpg') },
  { id: 'm-120', mediaType: 'movie', title: 'Властелин колец: Братство Кольца', year: 2001, rating: 8.4, durationMin: 178, genres: ['Фэнтези', 'Приключения', 'Экшен'], genreIds: ['fantasy', 'adventure', 'action'], moods: ['atmospheric', 'drive', 'heartfelt'], overview: 'Хоббит Фродо и его спутники отправляются в опасный поход, чтобы уничтожить Кольцо Всевластья.', posterUrl: P('/6oom5QYQ2yQTMJIbnvbkBL9cHo6.jpg') },
  { id: 'm-137113', mediaType: 'movie', title: 'Грань будущего', year: 2014, rating: 7.6, durationMin: 113, genres: ['Фантастика', 'Экшен'], genreIds: ['scifi', 'action'], moods: ['drive', 'think'], overview: 'Солдат попадает во временную петлю на поле боя с пришельцами и с каждым днём становится сильнее.', posterUrl: P('/xjw5trHV7Mwo61P0kCTy8paE3O2.jpg') },

  // Action & Adventure
  { id: 'm-155', mediaType: 'movie', title: 'Тёмный рыцарь', year: 2008, rating: 8.5, durationMin: 152, genres: ['Экшен', 'Криминал', 'Триллер'], genreIds: ['action', 'crime', 'thriller'], moods: ['drive', 'suspense', 'think'], overview: 'Бэтмен сталкивается с хаотичным гением преступного мира — Джокером, проверяющим Готэм на прочность.', posterUrl: P('/qJ2tW6WMUDux911r6m7haRef0WH.jpg') },
  { id: 'm-76341', mediaType: 'movie', title: 'Безумный Макс: Дорога ярости', year: 2015, rating: 7.6, durationMin: 120, genres: ['Экшен', 'Приключения'], genreIds: ['action', 'adventure'], moods: ['drive'], overview: 'Бешеная погоня по постапокалиптической пустыне за свободу и спасение от тирана.', posterUrl: P('/8tZYtuWezp8JbcsvHYO0O46tFbo.jpg') },
  { id: 'm-245891', mediaType: 'movie', title: 'Джон Уик', year: 2014, rating: 7.4, durationMin: 101, genres: ['Экшен', 'Триллер'], genreIds: ['action', 'thriller'], moods: ['drive', 'atmospheric'], overview: 'Бывший легендарный киллер возвращается из отставки, чтобы отомстить тем, кто лишил его последнего покоя.', posterUrl: P('/fZPSd91yGE9fCcCe6OoQr6E3Bev.jpg') },
  { id: 'm-361743', mediaType: 'movie', title: 'Топ Ган: Мэверик', year: 2022, rating: 8.2, durationMin: 131, genres: ['Экшен', 'Драма'], genreIds: ['action', 'drama'], moods: ['drive', 'heartfelt'], overview: 'Легендарный пилот-испытатель возвращается в элитную лётную школу ради почти невыполнимой миссии.', posterUrl: P('/62HCnUTziyWcpDaBO2i1DX17ljH.jpg') },
  { id: 'm-359724', mediaType: 'movie', title: 'Ford против Ferrari', year: 2019, rating: 8.0, durationMin: 152, genres: ['Драма', 'Экшен', 'История'], genreIds: ['drama', 'action', 'history'], moods: ['drive', 'heartfelt'], overview: 'Конструктор Кэрролл Шелби и бесстрашный гонщик Кен Майлз бросают вызов Ferrari в Ле-Мане.', posterUrl: P('/dR1Ju50iudrOh3YgfwkAU1g2HZe.jpg') },
  { id: 'm-339403', mediaType: 'movie', title: 'Малыш на драйве', year: 2017, rating: 7.5, durationMin: 113, genres: ['Экшен', 'Криминал'], genreIds: ['action', 'crime'], moods: ['drive', 'light'], overview: 'Виртуозный водитель для ограблений живёт в ритме своего плейлиста, пока не встречает любовь.', posterUrl: P('/rmnQ9jKW72bHu8uKlMjPIb2VLMI.jpg') },
  { id: 'm-522627', mediaType: 'movie', title: 'Джентльмены', year: 2019, rating: 7.7, durationMin: 113, genres: ['Экшен', 'Криминал', 'Комедия'], genreIds: ['action', 'crime', 'comedy'], moods: ['drive', 'light', 'think'], overview: 'Талантливый выпускник Оксфорда решает продать свою лондонскую криминальную империю, но всё идёт не по плану.', posterUrl: P('/jtrhTYB7xSrJxR1vusu99nvnZ1g.jpg') },
  { id: 'm-718930', mediaType: 'movie', title: 'Быстрее пули', year: 2022, rating: 7.5, durationMin: 126, genres: ['Экшен', 'Комедия'], genreIds: ['action', 'comedy'], moods: ['drive', 'light'], overview: 'Пятеро наёмников оказываются в одном японском скоростном поезде, и их задания тесно переплетены.', posterUrl: P('/tVxDe01Zy3kZqaZRNiXFGDICdZk.jpg') },
  { id: 'm-98', mediaType: 'movie', title: 'Гладиатор', year: 2000, rating: 8.2, durationMin: 155, genres: ['Экшен', 'Драма', 'История'], genreIds: ['action', 'drama', 'history'], moods: ['drive', 'heartfelt'], overview: 'Преданный римский полководец становится гладиатором, чтобы отомстить вероломному императору.', posterUrl: P('/ty8TGRuvJLPUmAR1H1nRIsgwvim.jpg') },

  // Thriller, Crime & Detective
  { id: 'm-496243', mediaType: 'movie', title: 'Паразиты', year: 2019, rating: 8.5, durationMin: 132, genres: ['Триллер', 'Драма', 'Комедия'], genreIds: ['thriller', 'drama', 'comedy'], moods: ['think', 'suspense'], overview: 'Бедная корейская семья хитростью проникает в роскошный дом богачей, но находит там мрачную тайну.', posterUrl: P('/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg') },
  { id: 'm-546554', mediaType: 'movie', title: 'Достать ножи', year: 2019, rating: 7.8, durationMin: 130, genres: ['Детектив', 'Комедия', 'Криминал'], genreIds: ['crime', 'comedy'], moods: ['think', 'light'], overview: 'Эксцентричный детектив расследует загадочную смерть богатого автора детективов в его особняке.', posterUrl: P('/pThyQovXQrw2m0s9x82twj48Jq4.jpg') },
  { id: 'm-11324', mediaType: 'movie', title: 'Остров проклятых', year: 2010, rating: 8.2, durationMin: 138, genres: ['Триллер', 'Детектив'], genreIds: ['thriller', 'crime'], moods: ['think', 'suspense', 'atmospheric'], overview: 'Двое судебных приставов прибывают на изолированный остров расследовать исчезновение пациентки клиники.', posterUrl: P('/4GDy0PHYX3VRXUtwK5ysFbg3kEx.jpg') },
  { id: 'm-146233', mediaType: 'movie', title: 'Пленницы', year: 2013, rating: 8.1, durationMin: 153, genres: ['Триллер', 'Детектив', 'Драма'], genreIds: ['thriller', 'crime', 'drama'], moods: ['suspense', 'atmospheric'], overview: 'Когда пропадают две маленькие девочки, отчаявшийся отец начинает собственное расследование.', posterUrl: P('/uhviyuljj5c2fF74j5v2fA8f3W8.jpg') },
  { id: 'm-210577', mediaType: 'movie', title: 'Исчезнувшая', year: 2014, rating: 7.9, durationMin: 149, genres: ['Триллер', 'Детектив', 'Драма'], genreIds: ['thriller', 'crime', 'drama'], moods: ['suspense', 'think'], overview: 'В день пятой годовщины свадьбы бесследно исчезает жена, а все улики указывают на мужа.', posterUrl: P('/lv5xShBIDPe7m4ufdlV0IAc7Avk.jpg') },
  { id: 'm-807', mediaType: 'movie', title: 'Семь', year: 1995, rating: 8.4, durationMin: 127, genres: ['Криминал', 'Триллер', 'Детектив'], genreIds: ['crime', 'thriller'], moods: ['suspense', 'atmospheric', 'think'], overview: 'Двое детективов охотятся на маньяка, карающего жертв за семь смертных грехов.', posterUrl: P('/6yoghtyTpznpBik8EngEmJskVUO.jpg') },
  { id: 'm-1124', mediaType: 'movie', title: 'Престиж', year: 2006, rating: 8.2, durationMin: 130, genres: ['Триллер', 'Детектив', 'Драма'], genreIds: ['thriller', 'crime', 'drama'], moods: ['think', 'atmospheric', 'suspense'], overview: 'Одержимое соперничество двух иллюзионистов в Лондоне XIX века приводит к роковым последствиям.', posterUrl: P('/bdN3gXuIZYaJP7ftKK2sU0nPtEA.jpg') },
  { id: 'm-77', mediaType: 'movie', title: 'Помни', year: 2000, rating: 8.2, durationMin: 113, genres: ['Детектив', 'Триллер'], genreIds: ['crime', 'thriller'], moods: ['think', 'suspense'], overview: 'Человек с потерей кратковременной памяти ищет убийцу жены с помощью татуировок и снимков Polaroid.', posterUrl: P('/yuNs09hvpHVU1cBTCAk9zxsL2oW.jpg') },

  // Horror & Mystery
  { id: 'm-419430', mediaType: 'movie', title: 'Прочь', year: 2017, rating: 7.6, durationMin: 104, genres: ['Ужасы', 'Триллер', 'Детектив'], genreIds: ['horror', 'thriller', 'crime'], moods: ['suspense', 'think'], overview: 'Знакомство с родителями девушки в загородном поместье оборачивается жуткой ловушкой.', posterUrl: P('/tFXcEccSQMf3lfhfXKSU9iRBpa3.jpg') },
  { id: 'm-447332', mediaType: 'movie', title: 'Тихое место', year: 2018, rating: 7.4, durationMin: 90, genres: ['Ужасы', 'Триллер', 'Фантастика'], genreIds: ['horror', 'thriller', 'scifi'], moods: ['suspense', 'atmospheric'], overview: 'Семья вынуждена жить в полной тишине, чтобы не привлечь слепых монстров, охотящихся на звук.', posterUrl: P('/nAU74GmpUk7t5iklEp3bufwDq4n.jpg') },
  { id: 'm-493922', mediaType: 'movie', title: 'Реинкарнация', year: 2018, rating: 7.3, durationMin: 127, genres: ['Ужасы', 'Мистика', 'Триллер'], genreIds: ['horror', 'thriller'], moods: ['suspense', 'atmospheric'], overview: 'После смерти бабушки в семье начинают происходить пугающие события, раскрывающие тёмное наследие.', posterUrl: P('/p9fmuz2Oj3HtEJEqbIwkFGUhVUu.jpg') },
  { id: 'm-530385', mediaType: 'movie', title: 'Солнцестояние', year: 2019, rating: 7.2, durationMin: 147, genres: ['Ужасы', 'Драма', 'Мистика'], genreIds: ['horror', 'drama'], moods: ['atmospheric', 'suspense'], overview: 'Поездка друзей на древний шведский летний фестиваль превращается в тревожный языческий ритуал.', posterUrl: P('/7LEI8ulZzO5gy9Ww2NGCrKmZzDZ.jpg') },
  { id: 'm-694', mediaType: 'movie', title: 'Сияние', year: 1980, rating: 8.2, durationMin: 144, genres: ['Ужасы', 'Триллер'], genreIds: ['horror', 'thriller'], moods: ['atmospheric', 'suspense'], overview: 'Писатель устраивается зимним смотрителем в пустой горный отель, где постепенно теряет рассудок.', posterUrl: P('/nRj5511mZdTl4saWEPoj9QroTIu.jpg') },

  // Comedy & Romance
  { id: 'm-120467', mediaType: 'movie', title: 'Отель «Гранд Будапешт»', year: 2014, rating: 8.0, durationMin: 99, genres: ['Комедия', 'Приключения'], genreIds: ['comedy', 'adventure'], moods: ['light', 'atmospheric'], overview: 'Изящные приключения легендарного консьержа и его юного друга-коридорного вокруг украденной картины.', posterUrl: P('/eWdyYQreja6JGCzqHWXpWHDrrPo.jpg') },
  { id: 'm-587792', mediaType: 'movie', title: 'Зависнуть в Палм-Спрингс', year: 2020, rating: 7.4, durationMin: 90, genres: ['Комедия', 'Фантастика', 'Мелодрама'], genreIds: ['comedy', 'scifi', 'romance'], moods: ['light', 'heartfelt'], overview: 'Двое гостей на свадьбе в пустыне застревают в одном и том же дне и решают оторваться по полной.', posterUrl: P('/yf5IuMW6GHghu39kxA0oFx7Bxmj.jpg') },
  { id: 'm-116745', mediaType: 'movie', title: 'Невероятная жизнь Уолтера Митти', year: 2013, rating: 7.2, durationMin: 114, genres: ['Комедия', 'Приключения', 'Драма'], genreIds: ['comedy', 'adventure', 'drama'], moods: ['heartfelt', 'light', 'atmospheric'], overview: 'Скромный мечтатель отправляется в настоящее кругосветное путешествие в поисках пропавшего кадра.', posterUrl: P('/tY6ypjKOOtujhxiSwTftA4BgDb4.jpg') },
  { id: 'm-106646', mediaType: 'movie', title: 'Волк с Уолл-стрит', year: 2013, rating: 8.0, durationMin: 180, genres: ['Комедия', 'Криминал', 'История'], genreIds: ['comedy', 'crime', 'history'], moods: ['drive', 'light'], overview: 'Головокружительный взлёт и падение самого дерзкого брокера Нью-Йорка.', posterUrl: P('/34m2tygAYBGqA9MXKhRDtzYd4MR.jpg') },
  { id: 'm-194', mediaType: 'movie', title: 'Амели', year: 2001, rating: 7.9, durationMin: 122, genres: ['Комедия', 'Мелодрама'], genreIds: ['comedy', 'romance'], moods: ['light', 'heartfelt', 'atmospheric'], overview: 'Мечтательная парижанка тайно устраивает маленькие чудеса для окружающих, пока не встречает свою любовь.', posterUrl: P('/nSxDa3M9aMvGVLoItzWTepQ5h5d.jpg') },
  { id: 'm-490132', mediaType: 'movie', title: 'Зелёная книга', year: 2018, rating: 8.2, durationMin: 130, genres: ['Драма', 'Комедия', 'История'], genreIds: ['drama', 'comedy', 'history'], moods: ['heartfelt', 'light'], overview: 'Утончённый пианист и прямолинейный водитель отправляются в турне по югу США 1960-х.', posterUrl: P('/7BsvSuDQuoqhWmU2fL7W2GOcZHU.jpg') },
  { id: 'm-137', mediaType: 'movie', title: 'День сурка', year: 1993, rating: 7.6, durationMin: 101, genres: ['Комедия', 'Фэнтези', 'Мелодрама'], genreIds: ['comedy', 'fantasy', 'romance'], moods: ['light', 'heartfelt'], overview: 'Циничный телеведущий вынужден снова и снова проживать один и тот же зимний день в маленьком городке.', posterUrl: P('/gCgt1WARPZaXnq523ySQEUKinCs.jpg') },
  { id: 'm-59436', mediaType: 'movie', title: 'Полночь в Париже', year: 2011, rating: 7.5, durationMin: 94, genres: ['Комедия', 'Фэнтези', 'Мелодрама'], genreIds: ['comedy', 'fantasy', 'romance'], moods: ['atmospheric', 'light', 'heartfelt'], overview: 'Писатель-романтик каждую полночь в Париже чудесным образом переносится в золотые 1920-е годы.', posterUrl: P('/4wBG5kbfagTQclETblPRRGihk0I.jpg') },
  { id: 'm-38', mediaType: 'movie', title: 'Вечное сияние чистого разума', year: 2004, rating: 8.1, durationMin: 108, genres: ['Мелодрама', 'Драма', 'Фантастика'], genreIds: ['romance', 'drama', 'scifi'], moods: ['atmospheric', 'heartfelt', 'think'], overview: 'После болезненного расставания пара решает стереть воспоминания друг о друге.', posterUrl: P('/5MwkWH9tYHv3mV9OdYTMR5qreIz.jpg') },
  { id: 'm-76', mediaType: 'movie', title: 'Перед рассветом', year: 1995, rating: 8.0, durationMin: 101, genres: ['Мелодрама', 'Драма'], genreIds: ['romance', 'drama'], moods: ['heartfelt', 'atmospheric'], overview: 'Случайно познакомившись в поезде, американец и француженка проводят одну незабываемую ночь в Вене.', posterUrl: P('/kf1Jb1c2JAOqjuzA3H4oDM263uB.jpg') },

  // Drama & Biography / History
  { id: 'm-244786', mediaType: 'movie', title: 'Одержимость', year: 2014, rating: 8.4, durationMin: 107, genres: ['Драма'], genreIds: ['drama'], moods: ['suspense', 'drive', 'think'], overview: 'Молодой барабанщик попадает в оркестр безжалостного дирижёра, где цена величия — на грани безумия.', posterUrl: P('/7fn624j5lj3xTme2SgiLCeuedmO.jpg') },
  { id: 'm-872585', mediaType: 'movie', title: 'Оппенгеймер', year: 2023, rating: 8.1, durationMin: 181, genres: ['Драма', 'История'], genreIds: ['drama', 'history'], moods: ['think', 'suspense', 'atmospheric'], overview: 'История физика Роберта Оппенгеймера и создания атомной бомбы, изменившей ход мировой истории.', posterUrl: P('/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg') },
  { id: 'm-205596', mediaType: 'movie', title: 'Игра в имитацию', year: 2014, rating: 8.0, durationMin: 113, genres: ['История', 'Драма', 'Триллер'], genreIds: ['history', 'drama', 'thriller'], moods: ['think', 'heartfelt'], overview: 'Математик Алан Тьюринг пытается взломать немецкий шифр «Энигма» во время Второй мировой войны.', posterUrl: P('/zSqJ1qFq8NXFfi7JeIYMlzyR0dx.jpg') },
  { id: 'm-424', mediaType: 'movie', title: 'Список Шиндлера', year: 1993, rating: 8.6, durationMin: 195, genres: ['История', 'Драма'], genreIds: ['history', 'drama'], moods: ['heartfelt', 'think'], overview: 'Реальная история Оскара Шиндлера, спасшего жизни более тысячи людей во время Холокоста.', posterUrl: P('/sF1U4EUQS8YHUYjNl3pMGNIQyr0.jpg') },
  { id: 'm-278', mediaType: 'movie', title: 'Побег из Шоушенка', year: 1994, rating: 8.7, durationMin: 142, genres: ['Драма', 'Криминал'], genreIds: ['drama', 'crime'], moods: ['heartfelt', 'think'], overview: 'Несправедливо осуждённый банкир находит дружбу и надежду за стенами самой суровой тюрьмы.', posterUrl: P('/9cqNxx0GxF0bflZmeSMuL5tnGzr.jpg') },
  { id: 'm-13', mediaType: 'movie', title: 'Форрест Гамп', year: 1994, rating: 8.5, durationMin: 142, genres: ['Драма', 'Комедия', 'Мелодрама'], genreIds: ['drama', 'comedy', 'romance'], moods: ['heartfelt', 'light'], overview: 'Удивительная история добродушного человека, невольно ставшего участником главных событий XX века.', posterUrl: P('/arw2vcBveWOVZr6pxd9XTd1TdQa.jpg') },
  { id: 'm-313369', mediaType: 'movie', title: 'Ла-Ла Ленд', year: 2016, rating: 7.9, durationMin: 128, genres: ['Драма', 'Мелодрама'], genreIds: ['drama', 'romance'], moods: ['heartfelt', 'atmospheric'], overview: 'Джазовый пианист и начинающая актриса влюбляются в Лос-Анджелесе, пытаясь воплотить свои мечты.', posterUrl: P('/uDO8zWDhfWwoFdKS4fzkUJt0Rf0.jpg') },
  { id: 'm-37799', mediaType: 'movie', title: 'Социальная сеть', year: 2010, rating: 7.4, durationMin: 120, genres: ['Драма', 'История'], genreIds: ['drama', 'history'], moods: ['think', 'drive'], overview: 'История создания Facebook в комнате гарвардского общежития, принесшая миллиарды и разрушившая дружбу.', posterUrl: P('/n0ybibhJtQ5icDqTp8eRytcIHJx.jpg') },
  { id: 'm-489', mediaType: 'movie', title: 'Умница Уилл Хантинг', year: 1997, rating: 8.2, durationMin: 126, genres: ['Драма'], genreIds: ['drama'], moods: ['heartfelt', 'think'], overview: 'Уборщик в MIT оказывается математическим гением, которому помогает обрести себя мудрый психотерапевт.', posterUrl: P('/bABCBKYBK7A5G1x0FzoeoNfuj2.jpg') },
  { id: 'm-550', mediaType: 'movie', title: 'Бойцовский клуб', year: 1999, rating: 8.4, durationMin: 139, genres: ['Драма', 'Триллер'], genreIds: ['drama', 'thriller'], moods: ['think', 'drive', 'atmospheric'], overview: 'Страдающий бессонницей офисный клерк и харизматичный бунтарь создают подпольный клуб.', posterUrl: P('/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg') },

  // Documentary
  { id: 'm-515042', mediaType: 'movie', title: 'Фри-соло', year: 2018, rating: 7.9, durationMin: 100, genres: ['Документальное', 'Приключения'], genreIds: ['documentary', 'adventure'], moods: ['suspense', 'drive', 'heartfelt'], overview: 'Скалолаз Алекс Хоннольд готовится покорить 900-метровую отвесную стену Эль-Капитан без страховки.', posterUrl: P('/v4QfYZMACODlWul9zuN9RxEyzGe.jpg') },
  { id: 'm-682110', mediaType: 'movie', title: 'Мой учитель-осьминог', year: 2020, rating: 8.0, durationMin: 85, genres: ['Документальное'], genreIds: ['documentary'], moods: ['heartfelt', 'atmospheric'], overview: 'Режиссёр заводит удивительную дружбу с диким осьминогом в подводном лесу у берегов ЮАР.', posterUrl: P('/kC69fV2v4v03w66B7y8F6k2Q2gT.jpg') },
  { id: 'm-656690', mediaType: 'movie', title: 'Социальная дилемма', year: 2020, rating: 7.5, durationMin: 94, genres: ['Документальное', 'Драма'], genreIds: ['documentary', 'drama'], moods: ['think', 'suspense'], overview: 'Бывшие инженеры соцсетей рассказывают, как алгоритмы незаметно управляют нашим вниманием.', posterUrl: P('/jcaM6V2tC4Qo7TUfgSEvTu5NDSh.jpg') },
  { id: 'tv-68595', mediaType: 'tv', title: 'Планета Земля II', year: 2016, rating: 8.8, durationMin: 50, genres: ['Документальное'], genreIds: ['documentary'], moods: ['atmospheric', 'heartfelt'], overview: 'Захватывающее путешествие по самым удивительным уголкам дикой природы в 4K.', posterUrl: P('/tUKomxy50suT4MyxjYfOIkkCoq3.jpg') },

  // Animation & Anime
  { id: 'm-324857', mediaType: 'movie', title: 'Человек-паук: Через вселенные', year: 2018, rating: 8.4, durationMin: 117, genres: ['Анимация', 'Экшен', 'Фантастика'], genreIds: ['animation', 'action', 'scifi'], moods: ['drive', 'light', 'heartfelt'], overview: 'Подросток Майлз Моралес объединяется с Людьми-пауками из других измерений ради спасения реальности.', posterUrl: P('/iiZZdoQBEYBv6id8su7ImL0oCbD.jpg') },
  { id: 'm-569094', mediaType: 'movie', title: 'Человек-паук: Паутина вселенных', year: 2023, rating: 8.4, durationMin: 140, genres: ['Анимация', 'Экшен', 'Фантастика'], genreIds: ['animation', 'action', 'scifi'], moods: ['drive', 'atmospheric'], overview: 'Майлз отправляется в путешествие по мультивселенной и бросает вызов элитному отряду Пауков.', posterUrl: P('/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg') },
  { id: 'm-129', mediaType: 'movie', title: 'Унесённые призраками', year: 2001, rating: 8.5, durationMin: 125, genres: ['Анимация', 'Фэнтези'], genreIds: ['animation', 'fantasy'], moods: ['atmospheric', 'heartfelt'], overview: 'Девочка Тихиро попадает в волшебный мир духов и должна спасти своих заколдованных родителей.', posterUrl: P('/39wmItIWsg5sZMyRUHLkWBcuVCM.jpg') },
  { id: 'm-508442', mediaType: 'movie', title: 'Душа', year: 2020, rating: 8.1, durationMin: 100, genres: ['Анимация', 'Комедия', 'Драма'], genreIds: ['animation', 'comedy', 'drama'], moods: ['heartfelt', 'light', 'think'], overview: 'Школьный учитель музыки попадает в мир душ и учится заново ценить вкус каждого мгновения жизни.', posterUrl: P('/hm58Jw4Lw8OIeECIq5qyPYhAeRJ.jpg') },
  { id: 'm-354912', mediaType: 'movie', title: 'Тайна Коко', year: 2017, rating: 8.2, durationMin: 105, genres: ['Анимация', 'Фэнтези'], genreIds: ['animation', 'fantasy'], moods: ['heartfelt', 'light'], overview: 'Юный гитарист Мигель попадает в красочный Мир мёртвых, чтобы раскрыть семейную тайну.', posterUrl: P('/gGEsBPAijhVUFoiNpgZXqRVWJt2.jpg') },
  { id: 'm-372058', mediaType: 'movie', title: 'Твоё имя', year: 2016, rating: 8.5, durationMin: 106, genres: ['Анимация', 'Мелодрама', 'Фэнтези'], genreIds: ['animation', 'romance', 'fantasy'], moods: ['heartfelt', 'atmospheric'], overview: 'Парень из Токио и девушка из горного городка необъяснимым образом начинают меняться телами во сне.', posterUrl: P('/q719jXXEzOoYaps6babgKnONONX.jpg') },
  { id: 'm-10681', mediaType: 'movie', title: 'ВАЛЛ·И', year: 2008, rating: 8.1, durationMin: 98, genres: ['Анимация', 'Фантастика'], genreIds: ['animation', 'scifi'], moods: ['heartfelt', 'light', 'atmospheric'], overview: 'Последний робот-уборщик на опустевшей Земле отправляется в космос вслед за загадочной Евой.', posterUrl: P('/hbhFnRzzg6ZDmm8YAmxBnQpQIPh.jpg') },

  // TV Series
  { id: 'tv-95396', mediaType: 'tv', title: 'Разделение', year: 2022, rating: 8.4, durationMin: 50, genres: ['Фантастика', 'Детектив', 'Драма'], genreIds: ['scifi', 'crime', 'drama'], moods: ['think', 'suspense', 'atmospheric'], overview: 'Сотрудники корпорации соглашаются хирургически разделить рабочие и личные воспоминания.', posterUrl: P('/lFf6LLrQjYldcZItzOkGmMMigP7.jpg') },
  { id: 'tv-94605', mediaType: 'tv', title: 'Аркейн', year: 2021, rating: 8.7, durationMin: 42, genres: ['Анимация', 'Экшен', 'Фэнтези'], genreIds: ['animation', 'action', 'fantasy'], moods: ['drive', 'atmospheric', 'heartfelt'], overview: 'Две сестры оказываются по разные стороны конфликта между сверкающим Пилтовером и мрачным Зауном.', posterUrl: P('/fqldf2t8ztc9aiwn3k6mlX3tvRT.jpg') },
  { id: 'tv-97546', mediaType: 'tv', title: 'Тед Лассо', year: 2020, rating: 8.4, durationMin: 35, genres: ['Комедия', 'Драма'], genreIds: ['comedy', 'drama'], moods: ['light', 'heartfelt'], overview: 'Неунывающий тренер по американскому футболу возглавляет английский футбольный клуб и покоряет всех добротой.', posterUrl: P('/5fhZdwP1DVJ0FyVH6vrFdHwpXIn.jpg') },
  { id: 'tv-136315', mediaType: 'tv', title: 'Медведь', year: 2022, rating: 8.3, durationMin: 35, genres: ['Драма', 'Комедия'], genreIds: ['drama', 'comedy'], moods: ['drive', 'heartfelt', 'suspense'], overview: 'Шеф-повар высокой кухни возвращается в Чикаго, чтобы спасти семейную сэндвичную.', posterUrl: P('/sHFlbKS3WLqMnp9t2ghADIJFnuQ.jpg') },
  { id: 'tv-70523', mediaType: 'tv', title: 'Тьма', year: 2017, rating: 8.4, durationMin: 55, genres: ['Фантастика', 'Детектив', 'Триллер'], genreIds: ['scifi', 'crime', 'thriller'], moods: ['think', 'atmospheric', 'suspense'], overview: 'Исчезновение ребёнка в немецком городке обнажает зловещую тайну, связывающую четыре семьи сквозь эпохи.', posterUrl: P('/apbrbWs8M9lyOpJYU5WXrpFbk1Z.jpg') },
  { id: 'tv-1396', mediaType: 'tv', title: 'Во все тяжкие', year: 2008, rating: 8.9, durationMin: 48, genres: ['Драма', 'Криминал', 'Триллер'], genreIds: ['drama', 'crime', 'thriller'], moods: ['suspense', 'think', 'drive'], overview: 'Учитель химии решает обеспечить семью опасным способом и постепенно превращается в короля криминального мира.', posterUrl: P('/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg') },
  { id: 'tv-100088', mediaType: 'tv', title: 'Одни из нас', year: 2023, rating: 8.6, durationMin: 55, genres: ['Драма', 'Экшен', 'Ужасы'], genreIds: ['drama', 'action', 'horror'], moods: ['atmospheric', 'suspense', 'heartfelt'], overview: 'Контрабандист Джоэл сопровождает девочку Элли через разрушенную пандемией Америку.', posterUrl: P('/uKvVjHNqB5VmOrdxqAt2F7J78ED.jpg') },
  { id: 'tv-87108', mediaType: 'tv', title: 'Чернобыль', year: 2019, rating: 8.7, durationMin: 60, genres: ['Драма', 'История', 'Триллер'], genreIds: ['drama', 'history', 'thriller'], moods: ['suspense', 'atmospheric', 'think'], overview: 'Хроника аварии на Чернобыльской АЭС и подвига людей, предотвративших катастрофу континентального масштаба.', posterUrl: P('/hlLXt2tOPT6RRnjiUmoxyG1LTFi.jpg') },
  { id: 'tv-66732', mediaType: 'tv', title: 'Очень странные дела', year: 2016, rating: 8.6, durationMin: 52, genres: ['Фантастика', 'Ужасы', 'Приключения'], genreIds: ['scifi', 'horror', 'adventure'], moods: ['atmospheric', 'suspense', 'drive'], overview: 'Исчезновение мальчика в тихом городке 1980-х открывает портал в мрачную Изнанку.', posterUrl: P('/49WJfeN0moxb9IPfGn8AIqMGskD.jpg') },
];

export function sortKinoItems(items: KinoItem[], sortBy: KinoSortBy, seed: string): KinoItem[] {
  if (sortBy === 'rating') {
    return [...items].sort((a, b) => b.rating - a.rating || b.year - a.year);
  }
  if (sortBy === 'newest') {
    return [...items].sort((a, b) => b.year - a.year || b.rating - a.rating);
  }
  return deterministicShuffle(items, seed);
}

/**
 * Strictly filters the built-in catalog according to all 6 independent filters.
 * Returns empty array if no item matches so UI can accurately display 0 and offer Reset.
 */
export function filterFallbackCatalog(config: KinoDeckConfig, seed: string): KinoItem[] {
  const filtered = FALLBACK_KINO_CATALOG.filter((item) => {
    if (config.type !== 'all' && item.mediaType !== config.type) return false;
    if (config.genres.length > 0 && !config.genres.some((g) => item.genreIds.includes(g))) {
      return false;
    }
    if (config.moods.length > 0 && !config.moods.some((m) => item.moods.includes(m))) {
      return false;
    }
    if (config.minRating > 0 && item.rating < config.minRating) return false;
    if (config.yearFrom !== null && item.year < config.yearFrom) return false;
    if (config.yearTo !== null && item.year > config.yearTo) return false;
    if (config.maxDuration !== null && item.durationMin !== null && item.durationMin > config.maxDuration) {
      return false;
    }
    if (config.minDuration !== null && item.durationMin !== null && item.durationMin < config.minDuration) {
      return false;
    }
    return true;
  });

  return sortKinoItems(filtered, config.sortBy, seed);
}
