// Русские строки Uppy (@uppy/core 6 + @uppy/dashboard 6) — только те, что видит модератор при
// загрузке с компьютера; остальные остаются английскими. Пакета @uppy/locales в зависимостях нет.

/** Плюрализация Uppy: 0 — «файл», 1 — «файла», 2 — «файлов». */
export function pluralizeRu(count: number): 0 | 1 | 2 {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return 0;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return 1;
  }
  return 2;
}

const files = (one: string, few: string, many: string) => ({ 0: one, 1: few, 2: many });

export const uppyLocaleRu = {
  pluralize: pluralizeRu,
  strings: {
    // @uppy/core
    youCanOnlyUploadX: files(
      'Можно загрузить только %{smart_count} файл',
      'Можно загрузить только %{smart_count} файла',
      'Можно загрузить только %{smart_count} файлов',
    ),
    exceedsSize: '%{file} больше допустимых %{size}',
    youCanOnlyUploadFileTypes: 'Можно загрузить только: %{types}',
    noMoreFilesAllowed: 'Больше файлов добавить нельзя',
    noDuplicates: 'Файл «%{fileName}» уже добавлен',
    failedToUpload: 'Не удалось загрузить %{file}',
    noInternetConnection: 'Нет подключения к интернету',
    connectedToInternet: 'Подключение восстановлено',
    cancel: 'Отмена',
    loading: 'Загрузка…',
    pleaseWait: 'Подождите',
    // @uppy/dashboard
    addMoreFiles: 'Добавить ещё',
    addingMoreFiles: 'Добавление файлов',
    dashboardTitle: 'Загрузка фото',
    back: 'Назад',
    removeFile: 'Убрать файл',
    error: 'Ошибка',
    myDevice: 'С компьютера',
    dropHint: 'Отпустите файлы здесь',
    uploadComplete: 'Загружено',
    uploadPaused: 'Пауза',
    resumeUpload: 'Продолжить',
    pauseUpload: 'Пауза',
    retryUpload: 'Повторить',
    cancelUpload: 'Отменить',
    xFilesSelected: files(
      'Выбран %{smart_count} файл',
      'Выбрано %{smart_count} файла',
      'Выбрано %{smart_count} файлов',
    ),
    uploadingXFiles: files(
      'Загружается %{smart_count} файл',
      'Загружаются %{smart_count} файла',
      'Загружается %{smart_count} файлов',
    ),
    processingXFiles: files(
      'Обрабатывается %{smart_count} файл',
      'Обрабатываются %{smart_count} файла',
      'Обрабатывается %{smart_count} файлов',
    ),
    addMore: 'Добавить ещё',
    save: 'Сохранить',
    dropPasteFiles: 'Перетащите фото сюда или %{browseFiles}',
    browseFiles: 'выберите на компьютере',
    uploading: 'Загрузка',
    complete: 'Готово',
    uploadFailed: 'Ошибка загрузки',
    paused: 'Пауза',
    retry: 'Повторить',
    pause: 'Пауза',
    resume: 'Продолжить',
    done: 'Готово',
    filesUploadedOfTotal: files(
      '%{complete} из %{smart_count} файла загружено',
      '%{complete} из %{smart_count} файлов загружено',
      '%{complete} из %{smart_count} файлов загружено',
    ),
    dataUploadedOfTotal: '%{complete} из %{total}',
    xTimeLeft: 'осталось %{time}',
    uploadXFiles: files(
      'Загрузить %{smart_count} файл',
      'Загрузить %{smart_count} файла',
      'Загрузить %{smart_count} файлов',
    ),
    uploadXNewFiles: files(
      'Загрузить ещё %{smart_count} файл',
      'Загрузить ещё %{smart_count} файла',
      'Загрузить ещё %{smart_count} файлов',
    ),
    upload: 'Загрузить',
    xMoreFilesAdded: files(
      'Добавлен ещё %{smart_count} файл',
      'Добавлено ещё %{smart_count} файла',
      'Добавлено ещё %{smart_count} файлов',
    ),
    showErrorDetails: 'Подробнее об ошибке',
  },
};
