import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { SocialSecurityCard } from '../../../shared/types/common'
import { STORAGE_KEYS, AUTOSAVE_INTERVAL } from '../../../shared/types/constant'
import { saveModuleData, loadModuleData } from '../../../shared/utils/storage'
import { normalizeCard } from '../../../shared/utils/migrate'
import { matchQuery } from '../../../shared/utils/pinyinSearch'

/** 社保卡store — 管理社保卡列表+照片索引 */
export const useSocialSecurityStore = defineStore('socialSecurity', function() {
  const cards = ref<SocialSecurityCard[]>([])
  const currentIndex = ref(-1)
  const searchQuery = ref('')

  const currentCard = computed(function() {
    if (currentIndex.value < 0 || currentIndex.value >= cards.value.length) return null
    return cards.value[currentIndex.value]
  })

  const filteredCards = computed(function() {
    const q = searchQuery.value
    if (!q.trim()) return cards.value
    return cards.value.filter(function(c) {
      // 支持拼音首字母（学生姓名/银行名）
      return matchQuery(q, c.studentName, c.idNumber, c.seq, c.bank, c.bankBranch)
    })
  })

  const stats = computed(function() {
    const total = cards.value.length
    const withPhoto = cards.value.filter(function(c) { return c['hasPhoto'] }).length
    const withBank = cards.value.filter(function(c) { return c.bank && c.bankCode }).length
    return { total, withPhoto, withBank }
  })

  /** 初始化 */
  function init() {
    const data = loadModuleData<SocialSecurityCard[]>(STORAGE_KEYS.socialSecurity)
    if (data && data.length > 0) {
      cards.value = data.map(function(c) { return normalizeCard(c) })
    }
  }

  function setCards(list: SocialSecurityCard[]) {
    cards.value = list.map(function(c) { return normalizeCard(c) })
    currentIndex.value = -1
    triggerAutoSave()
  }

  function addCard() {
    const maxSeq = cards.value.reduce(function(max, c) {
      return Math.max(max, c.seq || 0)
    }, 0)
    const card: SocialSecurityCard = {
      seq: maxSeq + 1, studentName: '', gender: '', ethnicity: '',
      idNumber: '', gradeClass: '', hasPhoto: false,
      account: '', bank: '', bankBranch: '', bankCode: '', remark: ''
    }
    cards.value.push(card)
    triggerAutoSave()
    return card
  }

  function updateCard(index: number, card: SocialSecurityCard) {
    if (index < 0 || index >= cards.value.length) return
    cards.value[index] = card
    triggerAutoSave()
  }

  function deleteCard(index: number) {
    if (index < 0 || index >= cards.value.length) return
    cards.value.splice(index, 1)
    if (currentIndex.value >= cards.value.length) currentIndex.value = -1
    triggerAutoSave()
  }

  function selectCard(index: number) {
    currentIndex.value = index
  }

  // ===== 自动保存 =====
  let autoSaveTimer: ReturnType<typeof setInterval> | null = null

  function triggerAutoSave() {
    saveModuleData(STORAGE_KEYS.socialSecurity, cards.value)
  }

  function startAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    autoSaveTimer = setInterval(function() {
      saveModuleData(STORAGE_KEYS.socialSecurity, cards.value)
    }, AUTOSAVE_INTERVAL)
    window.addEventListener('beforeunload', triggerAutoSave)
  }

  function stopAutoSave() {
    if (autoSaveTimer) clearInterval(autoSaveTimer)
    window.removeEventListener('beforeunload', triggerAutoSave)
  }

  return {
    cards, currentIndex, searchQuery,
    currentCard, filteredCards, stats,
    init, setCards, addCard, updateCard, deleteCard, selectCard,
    startAutoSave, stopAutoSave, triggerAutoSave
  }
})
