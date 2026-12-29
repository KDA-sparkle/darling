import type { QuestFarmApi } from '@shared/questfarm'
import type { AutoBumpApi } from '@shared/autobump'
import type { BadgesApi } from '@shared/badges'
import type { TwApi } from '@shared/twitch'
import type { DsApi } from '@shared/dbsearch'
import type { GrApi } from '@shared/greeter'
import type { TtsApi } from '@shared/ttsbot'
import type { TtsLocalApi } from '@shared/ttsLocal'
import type { ServerModApi } from '@shared/servermod'
import type { LinkApi } from '@shared/link'
import type { CkApi } from '@shared/checker'
import type { OnApi } from '@shared/onliner'
import type { QmApi } from '@shared/quickmsg'
import type { EsApi } from '@shared/embed'
import type { WsApi } from '@shared/profiles'
import type { ThApi } from '@shared/themes'
import type { MaApi } from '@shared/archive'
import type { SkApi } from '@shared/serverkit'
import type { TkApi } from '@shared/tickets'
import type { StatsApi } from '@shared/stats'
import type { SmApi } from '@shared/servermgr'
import type { WhApi } from '@shared/webhookstudio'
import type { SchApi } from '@shared/scheduler'
import type { NotifApi } from '@shared/notify'
import type { FrApi } from '@shared/friendmgr'
import type { BkApi } from '@shared/backup'
import type { PrApi } from '@shared/richpresence'
import type { DvApi } from '@shared/dynvalues'
import type { LyApi } from '@shared/lyrics'
import type { VmApi } from '@shared/voicemanager'
import type { WgApi } from '@shared/welcome'
import type { AfkApi } from '@shared/afk'
import type { GftApi } from '@shared/giffavtransfer'
import type { AfApi } from '@shared/autofriend'
import type { DcApi } from '@shared/dmcloser'
import type { FpApi } from '@shared/fakepings'
import type { ClApi } from '@shared/cleaner'
import type { ArApi } from '@shared/autoreact'
import type { BcApi } from '@shared/botchecker'
import type { AmApi } from '@shared/automsg'
import type { CvApi } from '@shared/checkvc'
import type { CxApi } from '@shared/cryptotx'
import type { DlApi } from '@shared/dmlogger'
import type { EcApi } from '@shared/emojicopier'
import type { GpApi } from '@shared/ghostping'
import type { GfApi } from '@shared/gifforward'
import type { GtApi } from '@shared/guildtag'
import type { UsApi } from '@shared/usersearch'
import type { PfApi } from '@shared/getprofile'
import type { IlApi } from '@shared/invitelookup'
import type { NsApi } from '@shared/netstatus'
import type { PayApi } from '@shared/payments'
import type { SdApi } from '@shared/scamdetector'
import type { StApi } from '@shared/statustracker'
import type { PtApi } from '@shared/profiletracker'
import type { MlApi } from '@shared/msglogger'
import type { SpdApi } from '@shared/speedtest'
import type { HpApi } from '@shared/honeypot'
import type { TbApi } from '@shared/transferbans'
import type { UatApi } from '@shared/useractivity'
import type { SavApi } from '@shared/serveractivity'
import type { SanApi } from '@shared/serveranalytics'
import type { RlApi } from '@shared/reactlogger'
import type { SbApi } from '@shared/selfbot'
import type { BhApi } from '@shared/bots'
import type { TstApi } from '@shared/timedstatus'
import type { TypApi } from '@shared/typingsim'
import type { RnApi } from '@shared/randomnick'
import type { AdApi } from '@shared/autodelete'
import type { PaApi } from '@shared/pingread'
import type { ArpApi } from '@shared/autoresponder'
import type { DpApi } from '@shared/dmpurge'
import type { PsApi } from '@shared/privacysweep'
import type { TrApi } from '@shared/ticketreply'
import type { SgApi } from '@shared/sessionguard'
import type { VlApi } from '@shared/valorant'
import type { SkrApi } from '@shared/steamkey'
import type { UwApi } from '@shared/uwufarm'
import type { GcApi } from '@shared/guildclone'
import type { DuApi } from '@shared/dump'
import type { IdcApi } from '@shared/idcollector'
import type { GwApi } from '@shared/giveaway'
import type { CrApi } from '@shared/cmdrunner'
import type { ClibApi } from '@shared/cmdlib'
import type { MwApi } from '@shared/msgwiper'
import type { UpApi } from '@shared/updater'
import type { SysApi } from '@shared/system'
import type { IdApi } from '@shared/identity'

declare global {
  interface Window {
    questfarm: QuestFarmApi
    autobump: AutoBumpApi
    badges: BadgesApi
    twitch: TwApi
    dbsearch: DsApi
    greeter: GrApi
    ttsbot: TtsApi
    ttsvoice: TtsLocalApi
    servermod: ServerModApi
    link: LinkApi
    checker: CkApi
    onliner: OnApi
    quickmsg: QmApi
    embed: EsApi
    workspaces: WsApi
    themes: ThApi
    archive: MaApi
    serverstudio: SkApi
    tickets: TkApi
    stats: StatsApi
    servermgr: SmApi
    webhookstudio: WhApi
    msgscheduler: SchApi
    notifcenter: NotifApi
    friendmgr: FrApi
    backup: BkApi
    richpresence: PrApi
    dynvalues: DvApi
    lyrics: LyApi
    voicemanager: VmApi
    welcome: WgApi
    afk: AfkApi
    giffavtransfer: GftApi
    autofriend: AfApi
    dmcloser: DcApi
    fakepings: FpApi
    cleaner: ClApi
    autoreact: ArApi
    botchecker: BcApi
    automsg: AmApi
    checkvc: CvApi
    cryptotx: CxApi
    dmlogger: DlApi
    emojicopier: EcApi
    ghostping: GpApi
    gifforward: GfApi
    guildtag: GtApi
    usersearch: UsApi
    getprofile: PfApi
    invitelookup: IlApi
    netstatus: NsApi
    payments: PayApi
    scamdetector: SdApi
    statustracker: StApi
    profiletracker: PtApi
    msglogger: MlApi
    speedtest: SpdApi
    honeypot: HpApi
    transferbans: TbApi
    useractivity: UatApi
    serveractivity: SavApi
    serveranalytics: SanApi
    reactlogger: RlApi
    selfbot: SbApi
    bothub: BhApi
    timedstatus: TstApi
    typingsim: TypApi
    randomnick: RnApi
    autodelete: AdApi
    pingread: PaApi
    autoresponder: ArpApi
    dmpurge: DpApi
    privacysweep: PsApi
    ticketreply: TrApi
    sessionguard: SgApi
    valorant: VlApi
    steamkey: SkrApi
    uwufarm: UwApi
    guildclone: GcApi
    dump: DuApi
    idcollector: IdcApi
    giveaway: GwApi
    cmdrunner: CrApi
    cmdlib: ClibApi
    msgwiper: MwApi
    updater: UpApi
    system: SysApi
    identity: IdApi
  }
}

export {}
