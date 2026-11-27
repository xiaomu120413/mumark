import { MuLogger } from '../common/MuLogger';
import { AbilityConstant, Configuration, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { systemShare } from '@kit.ShareKit';
import { RecentFileList } from '../domain/document/RecentFileList';
import { WindowViewportAdapter } from '../infrastructure/window/WindowViewportAdapter';

const VIEW_DATA = 'ohos.want.action.viewData';
const SEND_DATA = 'ohos.want.action.sendData';
const DOCUMENT_TYPES: string[] = [
  'text/markdown', 'text/x-markdown', 'text/plain', 'general.markdown', 'general.plain-text', 'text/html', 'general.html',
];

export default class EntryAbility extends UIAbility {
  private viewport: WindowViewportAdapter = new WindowViewportAdapter();
  private fileRequest: number = 0;
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    AppStorage.setOrCreate('checkpointRequest', 0);
    AppStorage.setOrCreate('pendingOpenUri', '');
    AppStorage.setOrCreate('titleControlsBottom', 0);
    AppStorage.setOrCreate('titleControlsWidth', 0);
    AppStorage.setOrCreate('colorMode', this.context.config.colorMode);
    this.receiveFile(want);
    MuLogger.info('EntryAbility onCreate');
  }

  onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    this.receiveFile(want);
  }

  onConfigurationUpdate(config: Configuration): void {
    this.context.config = config;
    AppStorage.setOrCreate('colorMode', config.colorMode);
  }

  private receiveFile(want: Want): void {
    // The system FileOpen chooser can deliver a granted URI without an action.
    if (want.action && want.action !== VIEW_DATA && want.action !== SEND_DATA) { return; }
    if (!want.action && !want.uri) { return; }
    const request = ++this.fileRequest;
    if (want.uri) {
      this.queueFile(want.uri, want.type ?? '');
      return;
    }
    if (want.action === SEND_DATA && canIUse('SystemCapability.Collaboration.SystemShare')) {
      systemShare.getSharedData(want).then((data: systemShare.SharedData) => {
        if (request !== this.fileRequest) { return; }
        const records = data.getRecords();
        if (records.length === 1 && records[0].uri) {
          this.queueFile(records[0].uri, records[0].utd);
        }
      }).catch(() => { MuLogger.warn('unable to read shared file request'); });
    }
  }

  private queueFile(uri: string, type: string): void {
    if (!uri.startsWith('file://') || (!DOCUMENT_TYPES.includes(type) &&
      !/\.(md|markdown|txt|html|htm)$/i.test(RecentFileList.identity(uri)))) {
      MuLogger.warn('unsupported file type');
      return;
    }
    AppStorage.setOrCreate('pendingOpenUri', uri);
    MuLogger.info('external file queued');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/HomePage', (err) => {
      if (err.code) {
        MuLogger.error(`Failed to load content: ${JSON.stringify(err)}`);
        return;
      }
      MuLogger.info('HomePage loaded');
      windowStage.getMainWindow().then((win: window.Window) => {
        this.viewport.attach(win);
      }).catch((error: Object) => { MuLogger.error(`main window unavailable: ${String(error)}`); });
    });
  }

  onWindowStageDestroy(): void {
    this.viewport.detach();
    MuLogger.info('EntryAbility onWindowStageDestroy');
  }

  onForeground(): void {
    MuLogger.info('EntryAbility onForeground');
  }

  onBackground(): void {
    AppStorage.setOrCreate('checkpointRequest', (AppStorage.get<number>('checkpointRequest') ?? 0) + 1);
    MuLogger.info('EntryAbility onBackground');
  }
}
