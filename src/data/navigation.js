export const navGroups = [
  {
    id: 'afterClass',
    label: '课后工作',
    description: '今日课次与课后工作',
    mark: '课',
    icon: 'after-class',
    items: [
      { id: 'schedule', label: '课表', mark: '表', icon: 'schedule', description: '按日期查看上课安排' },
      { id: 'tasks', label: '今日课后', mark: '课', icon: 'today-tasks' },
      { id: 'supervision', label: '教管看板', mark: '管', icon: 'supervision', description: '老师完成情况与评分' },
      { id: 'production', label: '制作中心', mark: '制', icon: 'production' }
    ]
  },
  {
    id: 'basic',
    label: '基础信息',
    description: '老师、学生、班级、关联课程与学习资源',
    mark: '信',
    icon: 'basic-info',
    items: [
      { id: 'teachers', label: '老师', mark: '师', icon: 'teacher' },
      { id: 'students', label: '学生', mark: '生', icon: 'student' },
      { id: 'classes', label: '班级', mark: '班', icon: 'class' },
      { id: 'courseCategories', label: '关联课程', mark: '包', icon: 'course' },
      { id: 'externalLinks', label: '学习资源', mark: '链', icon: 'external-link' }
    ]
  },
  {
    id: 'materials',
    label: '素材档案',
    description: '课次素材、归档与课外事项',
    mark: '档',
    icon: 'materials',
    items: [
      { id: 'courses', label: '课程资料', mark: '课', icon: 'course' },
      { id: 'courseware', label: '课件库', mark: '件', icon: 'courseware', description: '按目录管理和预览课件' },
      { id: 'archives', label: '档案中心', mark: '档', icon: 'archive' },
      { id: 'extraTasks', label: '课外任务', mark: '外', icon: 'extra-task' }
    ]
  },
  {
    id: 'operations',
    label: '运营配置',
    description: '导入、模板与系统',
    mark: '配',
    icon: 'operations',
    items: [
      { id: 'imports', label: '数据导入', mark: '导', icon: 'imports' },
      { id: 'campuses', label: '校区管理', mark: '区', icon: 'campus' },
      { id: 'templates', label: '模板配置', mark: '配', icon: 'template' },
      { id: 'accountManagement', label: '账号管理', mark: '账', icon: 'account' },
      { id: 'roleManagement', label: '角色管理', mark: '角', icon: 'role' },
      { id: 'permissionResources', label: '权限资源', mark: '权', icon: 'permission' },
      { id: 'settings', label: '系统配置', mark: '系', icon: 'settings' }
    ]
  }
]
