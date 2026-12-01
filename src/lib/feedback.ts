import { ElMessage, ElMessageBox } from 'element-plus'
import 'element-plus/theme-chalk/el-message.css'
import 'element-plus/theme-chalk/el-message-box.css'
import 'element-plus/theme-chalk/el-overlay.css'

export function errorText(error: unknown) {
  if (error instanceof Error && error.message.startsWith('提示：')) return error.message.slice(3)
  const code = (error as { code?: string } | null)?.code
  if (code === '42P01' || code === 'PGRST205')
    return '数据表尚未配置，请先按 docs/SETUP.md 执行数据库迁移。'
  if (code === '42501') return '没有操作权限，请确认白名单及数据归属。'
  if (code === '23503') return '关联记录已变化，请刷新后重新选择。'
  if (code === '23514' || code === '22001' || code === 'P0001')
    return '内容或关联照片不符合要求，请检查输入后重试。'
  if (code === 'PGRST116') return '记录已被修改或删除，请刷新后重试。'
  return '操作未完成，请检查网络、登录状态和后台配置后重试。'
}
export const notifyError = (error: unknown) => ElMessage.error(errorText(error))
export const success = (message = '已保存') => ElMessage.success(message)
export async function confirmDelete(message = '删除后无法在页面恢复，确定继续吗？') {
  try {
    await ElMessageBox.confirm(message, '确认删除', {
      confirmButtonText: '确定删除',
      cancelButtonText: '取消',
      type: 'warning',
    })
    return true
  } catch {
    return false
  }
}
