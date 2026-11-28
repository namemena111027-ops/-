import { PageHeader } from '../components/layout'
import { Surface } from '../components/ui'
import { useApp } from '../app/AppState'
import { LIVE_CONFIGURED } from '../config'

const DONE = [
  '學生端：首頁車況、路線、站點、回報、通知、歷史（展示模式可完整操作）',
  '六種車況狀態：尚未確認、已確認正常、延誤、取消、資料過期、無法連線',
  '回報機制：四步驟回報、相同情況合併、頻率限制、回報有效期限',
  '管理端（展示模式）：事件查證流程、班次狀態更新、公告發布／更正／撤銷、班表修改、稽核紀錄',
  '正式模式架構：資料表、Row Level Security、伺服器端權限檢查的資料庫函式，並在 PostgreSQL 上測試',
  '自動化測試與 GitHub Actions 部署',
]

const NOT_YET = [
  '正式班表、站名與時間：尚未取得，因此沒有任何真實班次資料',
  '校車 GPS：沒有授權資料來源，所以不顯示地圖與車輛位置',
  '正式模式上線：需要校方授權帳號與 Supabase 專案設定',
  '手機背景推播：需要額外的推播服務，目前只有站內通知',
]

export function AboutPage() {
  const { adapter } = useApp()
  return (
    <>
      <PageHeader title="關於校車等車" eyebrow="Case Study">
        校車可能會遲到，但資訊不應該失聯。
      </PageHeader>
      <div className="prose stack">
        <Surface as="section" radius={24} className="prose-card">
          <h2>問題的起點</h2>
          <p>我因為草屯線學生專車經常延誤、缺少及時資訊，而開始思考如何改善學生等車的體驗。</p>
          <p>
            等車本來只是「到站、上車」。但當車遲遲沒有出現，學生不知道今天有沒有發車、是不是只是延誤、校方知不知道、有沒有替代安排、該繼續等還是找人幫忙。
            問題不只是遲到，而是<b>資訊斷線</b>。
          </p>
          <p className="small muted">目前沒有班次異常的統計資料，所以這裡不寫延誤率、停駛次數或平均延誤時間。</p>
        </Surface>
        <Surface as="section" radius={24} className="prose-card">
          <h2>設計決策</h2>
          <dl className="qa">
            <dt>為什麼首頁把車況放在最明顯的位置？</dt>
            <dd>學生打開網站只想知道一件事：現在能不能確定車會來。路線、站點、公告都排在這個答案之後。</dd>
            <dt>為什麼沒有 GPS 就不畫地圖？</dt>
            <dd>一張畫著假車輛的地圖，比沒有地圖更危險。沒有授權定位資料時，只顯示表定時間軸，並說明那是表定。</dd>
            <dt>為什麼學生回報不能直接變成官方公告？</dt>
            <dd>回報可能有誤、可能重複，也可能被惡意灌票。回報只用來提醒校方查證；多少人回報都不會自動宣告停駛。</dd>
            <dt>為什麼管理端需要權限驗證？</dt>
            <dd>錯誤的「取消」公告可能讓學生離開站點。正式模式的每一個寫入都由資料庫再檢查一次身分，不是靠瀏覽器裡的一個開關。</dd>
            <dt>為什麼要區分過期資料？</dt>
            <dd>二十分鐘前的「準時」不等於現在準時。超過有效時間的確認會被標示為過期，而不是繼續顯示正常。</dd>
          </dl>
        </Surface>
        <Surface as="section" radius={24} className="prose-card">
          <h2>資訊可信度</h2>
          <ul>
            <li>沒有資料＝「尚未確認」，不是「正常」。</li>
            <li>只有校方確認與授權定位能產生「正常／延誤／取消」。</li>
            <li>每個狀態都附上來源、確認時間與有效期限；狀態不只靠顏色區分，也有文字與圖示。</li>
            <li>網路中斷會顯示為連線問題，絕不顯示成「校車未到」。</li>
          </ul>
        </Surface>
        <Surface as="section" radius={24} className="prose-card">
          <h2>目前完成的功能</h2>
          <ul>
            {DONE.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <h2>尚未啟用</h2>
          <ul>
            {NOT_YET.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <p className="small muted">
            目前資料模式：{adapter.mode === 'live' ? '正式資料' : '展示模式'}；正式後端設定：{LIVE_CONFIGURED ? '已提供' : '尚未提供'}。
          </p>
        </Surface>
        <Surface as="section" radius={24} className="prose-card">
          <h2>隱私保護</h2>
          <p>查看車況不需要登入。回報不需要姓名、學號、電話或位置；正式模式只用匿名帳號做頻率限制，公開畫面只顯示彙整後的數量。</p>
          <p>網站不使用學校校徽，也不代表學校官方立場，除非日後取得正式授權。</p>
        </Surface>
        <Surface as="section" radius={24} className="prose-card">
          <h2>個人貢獻與 AI 協作</h2>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">項目</th>
                <th scope="col">由誰負責</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>發現問題、提出需求與產品原則</td>
                <td>Lucius</td>
              </tr>
              <tr>
                <td>介面方向、資訊可信度原則、驗收標準</td>
                <td>Lucius 提出與決定</td>
              </tr>
              <tr>
                <td>程式、資料庫設計、測試程式與部署設定</td>
                <td>AI（Anthropic 的 Claude）依需求撰寫</td>
              </tr>
              <tr>
                <td>自動化測試執行</td>
                <td>AI 執行，結果記錄在 docs/test-report.md</td>
              </tr>
              <tr>
                <td>實機驗收（手機、電腦）</td>
                <td>由 Lucius 進行（尚待完成）</td>
              </tr>
            </tbody>
          </table>
        </Surface>
      </div>
    </>
  )
}
