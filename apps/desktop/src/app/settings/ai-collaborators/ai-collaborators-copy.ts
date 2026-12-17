import { type BundledLocale, isBundledLocale, useI18n } from '@/i18n'

export interface AiCollaboratorsCopy {
  actionsColumn: string
  adminOnlyDescription: string
  adminOnlyTitle: string
  agentColumn: string
  assignedColumn: string
  cancel: string
  configure: string
  agentFallback: string
  assignFailed: string
  assignOwner: string
  assigning: string
  displaying: (start: number, end: number, total: number) => string
  emptyDesc: string
  emptyTitle: string
  loadFailed: string
  nameInvalid: string
  nameLabel: string
  namePlaceholder: string
  loading: string
  manageTitle: string
  nextPage: string
  noResults: (searchTerm: string) => string
  noUser: string
  ownerColumn: string
  ownerFallback: string
  ownerLabel: (agentName: string) => string
  pageOf: (page: number, totalPages: number) => string
  previousPage: string
  retry: string
  save: string
  searchPlaceholder: string
  selectOrg: string
  subtitle: string
  title: string
  you: string
}

const en: AiCollaboratorsCopy = {
  actionsColumn: 'Actions',
  assignedColumn: 'Assigned',
  cancel: 'Cancel',
  configure: 'Configure',
  nameInvalid: 'Enter a name between 1 and 80 characters.',
  nameLabel: 'AI Collaborator name',
  namePlaceholder: 'Enter a name',
  save: 'Save',
  adminOnlyDescription: 'Only organization admins can manage AI Collaborators.',
  adminOnlyTitle: 'Organization admins only',
  agentColumn: 'AI Collaborator',
  agentFallback: 'AI Agent',
  assignFailed: 'Couldn’t assign the owner',
  assignOwner: 'Assign owner',
  assigning: 'Assigning…',
  displaying: (start, end, total) => `Displaying ${start} – ${end} of ${total}`,
  emptyDesc: 'AI collaborators added to this organization show up here.',
  emptyTitle: 'No AI Collaborators yet',
  loadFailed: 'Couldn’t load AI Collaborators.',
  loading: 'Loading AI Collaborators…',
  nextPage: 'Next page',
  noResults: searchTerm =>
    searchTerm ? `No AI Collaborators found matching “${searchTerm}”.` : 'No AI Collaborators found.',
  noUser: 'No user',
  ownerColumn: 'Owner',
  ownerFallback: 'Owner',
  ownerLabel: agentName => `Owner for ${agentName}`,
  pageOf: (page, totalPages) => `Page ${page} of ${totalPages}`,
  previousPage: 'Previous page',
  retry: 'Try again',
  searchPlaceholder: 'Search…',
  selectOrg: 'Select an organization to view AI Collaborators.',
  subtitle: 'Manage AI collaborators in your organization.',
  manageTitle: 'Manage AI Collaborators',
  title: 'AI Collaborators',
  you: 'You'
}

const fr: AiCollaboratorsCopy = {
  actionsColumn: 'Actions',
  assignedColumn: 'Assigné',
  cancel: 'Annuler',
  configure: 'Configurer',
  nameInvalid: 'Saisissez un nom de 1 à 80 caractères.',
  nameLabel: 'Nom du collaborateur IA',
  namePlaceholder: 'Saisissez un nom',
  save: 'Enregistrer',
  adminOnlyDescription: 'Seuls les administrateurs de l’organisation peuvent gérer les collaborateurs IA.',
  adminOnlyTitle: 'Réservé aux administrateurs',
  agentColumn: 'Collaborateur IA',
  agentFallback: 'Agent IA',
  assignFailed: 'Impossible d’attribuer le propriétaire',
  assignOwner: 'Attribuer un propriétaire',
  assigning: 'Attribution…',
  displaying: (start, end, total) => `Affichage de ${start} – ${end} sur ${total}`,
  emptyDesc: 'Les collaborateurs IA ajoutés à cette organisation apparaissent ici.',
  emptyTitle: 'Aucun collaborateur IA pour le moment',
  loadFailed: 'Impossible de charger les collaborateurs IA.',
  loading: 'Chargement des collaborateurs IA…',
  nextPage: 'Page suivante',
  noResults: searchTerm =>
    searchTerm
      ? `Aucun collaborateur IA trouvé pour « ${searchTerm} ».`
      : 'Aucun collaborateur IA trouvé.',
  noUser: 'Aucun utilisateur',
  ownerColumn: 'Propriétaire',
  ownerFallback: 'Propriétaire',
  ownerLabel: agentName => `Propriétaire de ${agentName}`,
  pageOf: (page, totalPages) => `Page ${page} sur ${totalPages}`,
  previousPage: 'Page précédente',
  retry: 'Réessayer',
  searchPlaceholder: 'Rechercher…',
  selectOrg: 'Sélectionnez une organisation pour voir les collaborateurs IA.',
  subtitle: 'Gérez les collaborateurs IA de votre organisation.',
  manageTitle: 'Gérer les collaborateurs IA',
  title: 'Collaborateurs IA',
  you: 'Vous'
}

const de: AiCollaboratorsCopy = {
  actionsColumn: 'Aktionen',
  assignedColumn: 'Zugewiesen',
  cancel: 'Abbrechen',
  configure: 'Konfigurieren',
  nameInvalid: 'Gib einen Namen mit 1 bis 80 Zeichen ein.',
  nameLabel: 'Name des KI-Mitarbeiters',
  namePlaceholder: 'Namen eingeben',
  save: 'Speichern',
  adminOnlyDescription: 'Nur Organisationsadministratoren können KI-Mitarbeiter verwalten.',
  adminOnlyTitle: 'Nur Organisationsadministratoren',
  agentColumn: 'KI-Mitarbeiter',
  agentFallback: 'KI-Agent',
  assignFailed: 'Besitzer konnte nicht zugewiesen werden',
  assignOwner: 'Besitzer zuweisen',
  assigning: 'Wird zugewiesen…',
  displaying: (start, end, total) => `${start} – ${end} von ${total} werden angezeigt`,
  emptyDesc: 'KI-Mitarbeiter, die dieser Organisation hinzugefügt werden, erscheinen hier.',
  emptyTitle: 'Noch keine KI-Mitarbeiter',
  loadFailed: 'KI-Mitarbeiter konnten nicht geladen werden.',
  loading: 'KI-Mitarbeiter werden geladen…',
  nextPage: 'Nächste Seite',
  noResults: searchTerm =>
    searchTerm
      ? `Keine KI-Mitarbeiter gefunden für „${searchTerm}“.`
      : 'Keine KI-Mitarbeiter gefunden.',
  noUser: 'Kein Benutzer',
  ownerColumn: 'Besitzer',
  ownerFallback: 'Besitzer',
  ownerLabel: agentName => `Besitzer von ${agentName}`,
  pageOf: (page, totalPages) => `Seite ${page} von ${totalPages}`,
  previousPage: 'Vorherige Seite',
  retry: 'Erneut versuchen',
  searchPlaceholder: 'Suchen…',
  selectOrg: 'Wähle eine Organisation aus, um KI-Mitarbeiter anzuzeigen.',
  subtitle: 'Verwalte die KI-Mitarbeiter in deiner Organisation.',
  manageTitle: 'KI-Mitarbeiter verwalten',
  title: 'KI-Mitarbeiter',
  you: 'Du'
}

const es: AiCollaboratorsCopy = {
  actionsColumn: 'Acciones',
  assignedColumn: 'Asignado',
  cancel: 'Cancelar',
  configure: 'Configurar',
  nameInvalid: 'Introduce un nombre de 1 a 80 caracteres.',
  nameLabel: 'Nombre del colaborador de IA',
  namePlaceholder: 'Introduce un nombre',
  save: 'Guardar',
  adminOnlyDescription: 'Solo los administradores de la organización pueden gestionar colaboradores de IA.',
  adminOnlyTitle: 'Solo administradores de la organización',
  agentColumn: 'Colaborador de IA',
  agentFallback: 'Agente de IA',
  assignFailed: 'No se pudo asignar el propietario',
  assignOwner: 'Asignar propietario',
  assigning: 'Asignando…',
  displaying: (start, end, total) => `Mostrando ${start} – ${end} de ${total}`,
  emptyDesc: 'Los colaboradores de IA añadidos a esta organización aparecen aquí.',
  emptyTitle: 'Aún no hay colaboradores de IA',
  loadFailed: 'No se pudieron cargar los colaboradores de IA.',
  loading: 'Cargando colaboradores de IA…',
  nextPage: 'Página siguiente',
  noResults: searchTerm =>
    searchTerm
      ? `No se encontraron colaboradores de IA que coincidan con «${searchTerm}».`
      : 'No se encontraron colaboradores de IA.',
  noUser: 'Sin usuario',
  ownerColumn: 'Propietario',
  ownerFallback: 'Propietario',
  ownerLabel: agentName => `Propietario de ${agentName}`,
  pageOf: (page, totalPages) => `Página ${page} de ${totalPages}`,
  previousPage: 'Página anterior',
  retry: 'Reintentar',
  searchPlaceholder: 'Buscar…',
  selectOrg: 'Selecciona una organización para ver los colaboradores de IA.',
  subtitle: 'Gestiona los colaboradores de IA de tu organización.',
  manageTitle: 'Gestionar colaboradores de IA',
  title: 'Colaboradores de IA',
  you: 'Tú'
}

const ja: AiCollaboratorsCopy = {
  actionsColumn: '操作',
  assignedColumn: '割り当て先',
  cancel: 'キャンセル',
  configure: '設定',
  nameInvalid: '1～80 文字の名前を入力してください。',
  nameLabel: 'AI コラボレーター名',
  namePlaceholder: '名前を入力',
  save: '保存',
  adminOnlyDescription: 'AI コラボレーターを管理できるのは組織の管理者のみです。',
  adminOnlyTitle: '組織の管理者のみ',
  agentColumn: 'AI コラボレーター',
  agentFallback: 'AI エージェント',
  assignFailed: 'オーナーを割り当てできませんでした',
  assignOwner: 'オーナーを割り当て',
  assigning: '割り当て中…',
  displaying: (start, end, total) => `${start} – ${end} / ${total} を表示`,
  emptyDesc: 'この組織に追加された AI コラボレーターがここに表示されます。',
  emptyTitle: 'AI コラボレーターはまだありません',
  loadFailed: 'AI コラボレーターを読み込めませんでした。',
  loading: 'AI コラボレーターを読み込み中…',
  nextPage: '次のページ',
  noResults: searchTerm =>
    searchTerm
      ? `「${searchTerm}」に一致する AI コラボレーターが見つかりません。`
      : 'AI コラボレーターが見つかりません。',
  noUser: 'ユーザーなし',
  ownerColumn: 'オーナー',
  ownerFallback: 'オーナー',
  ownerLabel: agentName => `${agentName} のオーナー`,
  pageOf: (page, totalPages) => `${totalPages} ページ中 ${page} ページ`,
  previousPage: '前のページ',
  retry: '再試行',
  searchPlaceholder: '検索…',
  selectOrg: 'AI コラボレーターを表示するには組織を選択してください。',
  subtitle: '組織の AI コラボレーターを管理します。',
  manageTitle: 'AI コラボレーターを管理',
  title: 'AI コラボレーター',
  you: 'あなた'
}

const zh: AiCollaboratorsCopy = {
  actionsColumn: '操作',
  assignedColumn: '已分配',
  cancel: '取消',
  configure: '配置',
  nameInvalid: '请输入 1 到 80 个字符的名称。',
  nameLabel: 'AI 协作者名称',
  namePlaceholder: '输入名称',
  save: '保存',
  adminOnlyDescription: '只有组织管理员可以管理 AI 协作者。',
  adminOnlyTitle: '仅限组织管理员',
  agentColumn: 'AI 协作者',
  agentFallback: 'AI 智能体',
  assignFailed: '无法分配所有者',
  assignOwner: '分配所有者',
  assigning: '正在分配…',
  displaying: (start, end, total) => `显示第 ${start} – ${end} 条，共 ${total} 条`,
  emptyDesc: '添加到该组织的 AI 协作者会显示在这里。',
  emptyTitle: '还没有 AI 协作者',
  loadFailed: '无法加载 AI 协作者。',
  loading: '正在加载 AI 协作者…',
  nextPage: '下一页',
  noResults: searchTerm =>
    searchTerm ? `未找到与“${searchTerm}”匹配的 AI 协作者。` : '未找到 AI 协作者。',
  noUser: '无用户',
  ownerColumn: '所有者',
  ownerFallback: '所有者',
  ownerLabel: agentName => `${agentName} 的所有者`,
  pageOf: (page, totalPages) => `第 ${page} 页，共 ${totalPages} 页`,
  previousPage: '上一页',
  retry: '重试',
  searchPlaceholder: '搜索…',
  selectOrg: '选择组织以查看 AI 协作者。',
  subtitle: '管理组织中的 AI 协作者。',
  manageTitle: '管理 AI 协作者',
  title: 'AI 协作者',
  you: '你'
}

const zhHant: AiCollaboratorsCopy = {
  actionsColumn: '操作',
  assignedColumn: '已指派',
  cancel: '取消',
  configure: '設定',
  nameInvalid: '請輸入 1 到 80 個字元的名稱。',
  nameLabel: 'AI 協作者名稱',
  namePlaceholder: '輸入名稱',
  save: '儲存',
  adminOnlyDescription: '只有組織管理員可以管理 AI 協作者。',
  adminOnlyTitle: '僅限組織管理員',
  agentColumn: 'AI 協作者',
  agentFallback: 'AI 智慧體',
  assignFailed: '無法指派擁有者',
  assignOwner: '指派擁有者',
  assigning: '正在指派…',
  displaying: (start, end, total) => `顯示第 ${start} – ${end} 筆，共 ${total} 筆`,
  emptyDesc: '加入此組織的 AI 協作者會顯示在這裡。',
  emptyTitle: '還沒有 AI 協作者',
  loadFailed: '無法載入 AI 協作者。',
  loading: '正在載入 AI 協作者…',
  nextPage: '下一頁',
  noResults: searchTerm =>
    searchTerm ? `找不到符合「${searchTerm}」的 AI 協作者。` : '找不到 AI 協作者。',
  noUser: '無使用者',
  ownerColumn: '擁有者',
  ownerFallback: '擁有者',
  ownerLabel: agentName => `${agentName} 的擁有者`,
  pageOf: (page, totalPages) => `第 ${page} 頁，共 ${totalPages} 頁`,
  previousPage: '上一頁',
  retry: '重試',
  searchPlaceholder: '搜尋…',
  selectOrg: '選擇組織以檢視 AI 協作者。',
  subtitle: '管理組織中的 AI 協作者。',
  manageTitle: '管理 AI 協作者',
  title: 'AI 協作者',
  you: '你'
}

const ru: AiCollaboratorsCopy = {
  actionsColumn: 'Действия',
  assignedColumn: 'Назначено',
  cancel: 'Отмена',
  configure: 'Настроить',
  nameInvalid: 'Введите имя длиной от 1 до 80 символов.',
  nameLabel: 'Имя ИИ-сотрудника',
  namePlaceholder: 'Введите имя',
  save: 'Сохранить',
  adminOnlyDescription: 'Управлять ИИ-сотрудниками могут только администраторы организации.',
  adminOnlyTitle: 'Только администраторы организации',
  agentColumn: 'ИИ-сотрудник',
  agentFallback: 'ИИ-агент',
  assignFailed: 'Не удалось назначить владельца',
  assignOwner: 'Назначить владельца',
  assigning: 'Назначение…',
  displaying: (start, end, total) => `Показано ${start} – ${end} из ${total}`,
  emptyDesc: 'ИИ-сотрудники, добавленные в эту организацию, появятся здесь.',
  emptyTitle: 'ИИ-сотрудников пока нет',
  loadFailed: 'Не удалось загрузить ИИ-сотрудников.',
  loading: 'Загрузка ИИ-сотрудников…',
  nextPage: 'Следующая страница',
  noResults: searchTerm =>
    searchTerm
      ? `Не найдено ИИ-сотрудников по запросу «${searchTerm}».`
      : 'ИИ-сотрудники не найдены.',
  noUser: 'Нет пользователя',
  ownerColumn: 'Владелец',
  ownerFallback: 'Владелец',
  ownerLabel: agentName => `Владелец: ${agentName}`,
  pageOf: (page, totalPages) => `Страница ${page} из ${totalPages}`,
  previousPage: 'Предыдущая страница',
  retry: 'Повторить',
  searchPlaceholder: 'Поиск…',
  selectOrg: 'Выберите организацию, чтобы просмотреть ИИ-сотрудников.',
  subtitle: 'Управляйте ИИ-сотрудниками вашей организации.',
  manageTitle: 'Управление ИИ-сотрудниками',
  title: 'ИИ-сотрудники',
  you: 'Вы'
}

const ar: AiCollaboratorsCopy = {
  actionsColumn: 'الإجراءات',
  assignedColumn: 'المخصص',
  cancel: 'إلغاء',
  configure: 'إعداد',
  nameInvalid: 'أدخل اسمًا من 1 إلى 80 حرفًا.',
  nameLabel: 'اسم المتعاون الذكي',
  namePlaceholder: 'أدخل اسمًا',
  save: 'حفظ',
  adminOnlyDescription: 'يمكن لمسؤولي المؤسسة فقط إدارة المتعاونين الأذكياء.',
  adminOnlyTitle: 'لمسؤولي المؤسسة فقط',
  agentColumn: 'المتعاون الذكي',
  agentFallback: 'وكيل ذكاء اصطناعي',
  assignFailed: 'تعذر تعيين المالك',
  assignOwner: 'تعيين مالك',
  assigning: 'جارٍ التعيين…',
  displaying: (start, end, total) => `عرض ${start} – ${end} من ${total}`,
  emptyDesc: 'يظهر المتعاونون الأذكياء المضافون إلى هذه المؤسسة هنا.',
  emptyTitle: 'لا يوجد متعاونون أذكياء بعد',
  loadFailed: 'تعذر تحميل المتعاونين الأذكياء.',
  loading: 'جارٍ تحميل المتعاونين الأذكياء…',
  nextPage: 'الصفحة التالية',
  noResults: searchTerm =>
    searchTerm
      ? `لم يتم العثور على متعاونين أذكياء يطابقون «${searchTerm}».`
      : 'لم يتم العثور على متعاونين أذكياء.',
  noUser: 'لا مستخدم',
  ownerColumn: 'المالك',
  ownerFallback: 'المالك',
  ownerLabel: agentName => `مالك ${agentName}`,
  pageOf: (page, totalPages) => `الصفحة ${page} من ${totalPages}`,
  previousPage: 'الصفحة السابقة',
  retry: 'إعادة المحاولة',
  searchPlaceholder: 'بحث…',
  selectOrg: 'اختر مؤسسة لعرض المتعاونين الأذكياء.',
  subtitle: 'إدارة المتعاونين الأذكياء في مؤسستك.',
  manageTitle: 'إدارة المتعاونين الأذكياء',
  title: 'المتعاونون الأذكياء',
  you: 'أنت'
}

const COPY: Record<BundledLocale, AiCollaboratorsCopy> = {
  ar,
  de,
  en,
  es,
  fr,
  ja,
  ru,
  zh,
  'zh-hant': zhHant
}

export function aiCollaboratorsCopy(locale: string): AiCollaboratorsCopy {
  return COPY[isBundledLocale(locale) ? locale : 'en']
}

export function useAiCollaboratorsCopy(): AiCollaboratorsCopy {
  const { locale } = useI18n()

  return aiCollaboratorsCopy(locale)
}
