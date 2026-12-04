// Подключение к проекту Supabase.
// Оба значения берутся в панели Supabase: Project Settings → API.
// Ключ publishable публичный по замыслу Supabase: он уходит в браузер каждому,
// кто открывает приложение. Данные защищены правилами доступа внутри базы,
// а не секретностью этого ключа.
window.INTEL_CONFIG = {
  supabaseUrl: 'https://mlsmybtspqqpsvbukbcj.supabase.co',
  supabaseAnonKey: 'sb_publishable_CKu6geqmax1MfiTOsiOanw_JH9dQJUE',
  // проход к Supabase через наш сервер для страниц КП (supabase.co в России режут)
  kpRelay: 'https://stock.adervis.ru/sb'
};
