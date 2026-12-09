import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, ProgressBar } from 'react-aria-components'
import { Icon, IconButton, Row, Section } from './ui'
import { canPickFolder, chooseExportFolder, clearExportFolder, getExportFolder, loadExportFolder } from '../export/exportFolder'
import { exportVideo, type ExportProgress } from '../export/exportVideo'
import { usePlayerStore } from '../store/usePlayerStore'

const PHASE_LABEL: Record<ExportProgress['phase'], string> = {
  audio: 'Rendering audio…',
  video: 'Rendering video',
  saving: 'Finishing file…',
}

export function ExportSection({ disabled }: { disabled: boolean }) {
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const abort = useRef<AbortController | null>(null)
  const [folderName, setFolderName] = useState<string | null>(() => getExportFolder()?.name ?? null)

  useEffect(() => {
    let live = true
    void loadExportFolder().then((dir) => live && setFolderName(dir?.name ?? null))
    return () => {
      live = false
    }
  }, [])

  const start = async () => {
    const controller = new AbortController()
    abort.current = controller
    usePlayerStore.getState().setError(null)
    setProgress({ phase: 'audio', progress: 0 })
    try {
      await exportVideo(setProgress, controller.signal)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        usePlayerStore.getState().setError(`Export failed: ${e instanceof Error ? e.message : String(e)}`)
      }
    } finally {
      abort.current = null
      setProgress(null)
    }
  }

  const pickFolder = async () => {
    try {
      const dir = await chooseExportFolder()
      if (dir) setFolderName(dir.name)
    } catch (e) {
      usePlayerStore.getState().setError(`Could not use that folder: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const resetFolder = () => {
    setFolderName(null)
    void clearExportFolder()
  }

  return (
    <Section title="Video">
      {canPickFolder && (
        <Row label="Save to">
          <Button className={folderName ? 'file-btn' : 'file-btn empty'} onPress={() => void pickFolder()} isDisabled={!!progress}>
            {folderName ?? 'Ask each time'}
          </Button>
          {folderName && (
            <IconButton label="Ask where to save each time" onPress={resetFolder} isDisabled={!!progress}>
              <Icon name="close" />
            </IconButton>
          )}
        </Row>
      )}
      <Button className="export-btn" onPress={() => void start()} isDisabled={disabled || !!progress}>
        Export video
        <span className="export-spec">1080p, 60 fps MP4</span>
      </Button>
      {progress &&
        createPortal(
          <div className="export-overlay" role="dialog" aria-modal="true" aria-label="Exporting video">
            <div className="export-card">
              <ProgressBar
                className="progress"
                aria-label={PHASE_LABEL[progress.phase]}
                value={progress.progress * 100}
                isIndeterminate={progress.phase === 'audio'}
              >
                {({ percentage }) => (
                  <>
                    <div className="progress-label">
                      <span>{PHASE_LABEL[progress.phase]}</span>
                      {progress.phase === 'video' && <span className="value">{Math.round(percentage ?? 0)}%</span>}
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: progress.phase === 'audio' ? undefined : `${percentage}%` }} />
                    </div>
                  </>
                )}
              </ProgressBar>
              <div className="export-note">Keep this tab open until it finishes.</div>
              <Button className="text-btn" onPress={() => abort.current?.abort()}>
                Cancel
              </Button>
            </div>
          </div>,
          document.body,
        )}
    </Section>
  )
}
