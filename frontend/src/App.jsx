import * as React from "react"
import { Header } from "@/components/Header"
import { Sidebar } from "@/components/Sidebar"
import { ShortsStudio } from "@/components/ShortsStudio"
import { CustomClipper } from "@/components/CustomClipper"
import { LongFormStudio } from "@/components/LongFormStudio"
import { 
  NewProjectModal, 
  CaptionPlaygroundModal, 
  LocalVideosModal, 
  YouTubeModal, 
  SettingsSidebar 
} from "@/components/Modals"
import { PromoPlaygroundModal, DEFAULT_PROMO_CONFIG } from "@/components/PromoPlaygroundModal"
import { DEFAULT_EFFECTS_CONFIG } from "@/components/EffectsStudioSection"
import { loadPromoConfigFromIDB, savePromoConfigToIDB } from "@/lib/promoStorage"

export default function App() {
  // Theme state
  const [colorTheme, setColorTheme] = React.useState(
    localStorage.getItem('openclip_color_theme') || 'midnight'
  )
  const [themeMode, setThemeMode] = React.useState(
    localStorage.getItem('openclip_mode') || 'dark'
  )

  // Navigation tab
  const [panel, setPanel] = React.useState("Source")
  const [activeTab, setActiveTab] = React.useState('shorts') // 'shorts', 'longform', 'dashboard', etc.
  const [searchQuery, setSearchQuery] = React.useState('')

  // Engine Architecture
  const [engineArch, setEngineArch] = React.useState('openclip_standard')

  // Shorts Configuration State
  const [videoPath, setVideoPath] = React.useState('')
  const [sourceFileName, setSourceFileName] = React.useState('')
  const [aspectRatio, setAspectRatio] = React.useState('9:16')
  const [clipCount, setClipCount] = React.useState(5)
  const [maxDuration, setMaxDuration] = React.useState(60)
  const [clipMargin, setClipMargin] = React.useState(5) // Lead-in margin in seconds (0 - 25s, default 5s)
  const [fallbackLayout, setFallbackLayout] = React.useState('face_centered')
  const [webcamSplit, setWebcamSplit] = React.useState(false)
  const [camPlacement, setCamPlacement] = React.useState('top')
  const [streamerMode, setStreamerMode] = React.useState('auto')
  const [manualCamBox, setManualCamBox] = React.useState([0, 60, 380, 260])
  const [manualGameBox, setManualGameBox] = React.useState([380, 0, 1540, 1080])

  // Caption Styling State
  const [availableFonts, setAvailableFonts] = React.useState([])
  const [fontFamily, setFontFamily] = React.useState('Montserrat')
  const [fontSize, setFontSize] = React.useState(68)
  const [primaryColor, setPrimaryColor] = React.useState('#FFFFFF')
  const [activeColor, setActiveColor] = React.useState('#FFD400')
  const [emphasisColor, setEmphasisColor] = React.useState('#00FFCC')
  const [strokeColor, setStrokeColor] = React.useState('#000000')
  const [rotationAngle, setRotationAngle] = React.useState(0)
  const [randomFlip, setRandomFlip] = React.useState(false)
  const [bgMode, setBgMode] = React.useState('none')
  const [strokeWidth, setStrokeWidth] = React.useState('2')
  const [autoEmphasis, setAutoEmphasis] = React.useState(true)

  // Music & Effects
  const [ostSelect, setOstSelect] = React.useState('none')
  const [musicLevel, setMusicLevel] = React.useState(-18)
  const [fxFlash, setFxFlash] = React.useState(true)
  const [fxProgress, setFxProgress] = React.useState(true)
  const [fxZoom, setFxZoom] = React.useState(true)
  const [effectsConfig, setEffectsConfig] = React.useState(DEFAULT_EFFECTS_CONFIG)

  // Social Promos Overlay State (persisted to IndexedDB)
  const [promoConfig, setPromoConfigState] = React.useState(DEFAULT_PROMO_CONFIG)
  const promoHydratedRef = React.useRef(false)

  React.useEffect(() => {
    let active = true
    loadPromoConfigFromIDB(DEFAULT_PROMO_CONFIG).then((loaded) => {
      if (active) {
        setPromoConfigState(loaded)
        promoHydratedRef.current = true
      }
    })
    return () => { active = false }
  }, [])

  const setPromoConfig = React.useCallback((updater) => {
    setPromoConfigState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater
      if (promoHydratedRef.current) {
        savePromoConfigToIDB(next)
      } else {
        // Even if edited before hydration settles, mark hydrated and persist user edit
        promoHydratedRef.current = true
        savePromoConfigToIDB(next)
      }
      return next
    })
  }, [])

  // Engine Pipeline & Generation State
  const [generationState, setGenerationState] = React.useState({
    status: 'idle',
    stage: 'Ready for input',
    progress: 0,
    logs: []
  })

  // Gallery State
  const [galleryProjects, setGalleryProjects] = React.useState([])
  const [activeProjectIdx, setActiveProjectIdx] = React.useState(0)
  const [activeClip, setActiveClip] = React.useState(null)

  // Modal open states
  const [isSettingsOpen, setIsSettingsOpen] = React.useState(false)
  const [isNewProjectOpen, setIsNewProjectOpen] = React.useState(false)
  const [isCaptionPlaygroundOpen, setIsCaptionPlaygroundOpen] = React.useState(false)
  const [isPromoPlaygroundOpen, setIsPromoPlaygroundOpen] = React.useState(false)
  const [isLocalVideosOpen, setIsLocalVideosOpen] = React.useState(false)
  const [isYouTubeOpen, setIsYouTubeOpen] = React.useState(false)

  // Sync colorTheme and themeMode to documentElement
  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme', colorTheme)
    localStorage.setItem('openclip_color_theme', colorTheme)
  }, [colorTheme])

  React.useEffect(() => {
    if (themeMode === 'dark') {
      document.documentElement.classList.add('dark')
      document.documentElement.classList.remove('light')
    } else {
      document.documentElement.classList.remove('dark')
      document.documentElement.classList.add('light')
    }
    localStorage.setItem('openclip_mode', themeMode)
  }, [themeMode])

  // Load gallery folders on mount
  const loadGallery = async () => {
    try {
      const res = await fetch('/api/gallery')
      const data = await res.json()
      const projects = data.projects || []
      setGalleryProjects(projects)
      if (projects.length > 0 && projects[0].clips && projects[0].clips.length > 0) {
        setActiveClip(projects[0].clips[0])
      }
    } catch (e) {
      console.error(e)
    }
  }

  // Load latest source video and saved captions style from config
  const loadInitialConfigAndVideo = async () => {
    try {
      // 1. Fetch saved config
      const resConfig = await fetch('/api/config')
      const configData = await resConfig.json()
      const serverFonts = Array.isArray(configData?.fonts) ? configData.fonts : []
      if (serverFonts.length > 0) {
        setAvailableFonts(serverFonts)
        // Dynamically register @font-face for every font in clipper/fonts/
        let styleEl = document.getElementById('openclip-dynamic-fonts')
        if (!styleEl) {
          styleEl = document.createElement('style')
          styleEl.id = 'openclip-dynamic-fonts'
          document.head.appendChild(styleEl)
        }
        styleEl.textContent = serverFonts.map((f) => {
          const fam = f.replace(/\.(ttf|otf)$/i, '').replace(/-(Regular|Bold|ExtraBold)$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2')
          return `@font-face { font-family: '${fam}'; src: url('/fonts/${f}'); font-display: swap; }\n@font-face { font-family: '${f}'; src: url('/fonts/${f}'); font-display: swap; }`
        }).join('\n')
      }
      const captionsCfg = configData?.config?.captions
      if (captionsCfg) {
        if (captionsCfg.font_file) {
          const ff = captionsCfg.font_file.replace(/\.(ttf|otf)$/i, '').replace(/-(Regular|Bold|ExtraBold)$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2')
          setFontFamily(ff)
        }
        if (captionsCfg.font_size) setFontSize(Number(captionsCfg.font_size))
        if (captionsCfg.primary_color) setPrimaryColor(captionsCfg.primary_color)
        if (captionsCfg.active_color) setActiveColor(captionsCfg.active_color)
        if (captionsCfg.emphasis_color) setEmphasisColor(captionsCfg.emphasis_color)
        if (captionsCfg.stroke_color) setStrokeColor(captionsCfg.stroke_color)
        if (captionsCfg.stroke_width !== undefined) setStrokeWidth(String(captionsCfg.stroke_width))
        if (captionsCfg.rotation_angle !== undefined) setRotationAngle(Number(captionsCfg.rotation_angle))
        if (captionsCfg.random_flip !== undefined) setRandomFlip(Boolean(captionsCfg.random_flip))
        if (captionsCfg.bg_mode) setBgMode(captionsCfg.bg_mode)
        if (captionsCfg.auto_detect_emphasis !== undefined) setAutoEmphasis(Boolean(captionsCfg.auto_detect_emphasis))
      }

      // 2. Fetch local videos
      const resVideos = await fetch('/api/local-videos')
      const dataVideos = await resVideos.json()
      if (dataVideos.videos && dataVideos.videos.length > 0) {
        const v = dataVideos.videos[0]
        setVideoPath(v.path)
        setSourceFileName(v.name)
      }
    } catch (e) {
      console.error("Failed to load initial studio config:", e)
    }
  }

  const pollIntervalRef = React.useRef(null)

  const stopPolling = () => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current)
      pollIntervalRef.current = null
    }
  }

  const syncPipelineStatus = async () => {
    try {
      const res = await fetch('/api/status')
      const status = await res.json()
      if (status && status.status) {
        setGenerationState({
          status: status.status,
          stage: status.stage || 'Ready for input',
          progress: status.progress || 0,
          logs: status.logs || []
        })
        if (status.status === 'processing') {
          pollStatus()
        }
      }
    } catch (e) {
      console.error("Failed to sync pipeline status:", e)
    }
  }

  React.useEffect(() => {
    loadGallery()
    loadInitialConfigAndVideo()
    syncPipelineStatus()
    return () => stopPolling()
  }, [])

  // Start Generation Dispatcher
  const triggerClipping = async (isShuffle = false) => {
    if (!videoPath) {
      alert("Please select or upload a source video first.")
      return
    }

    setGenerationState(prev => ({
      ...prev,
      status: 'processing',
      stage: 'Dispatching generation...',
      progress: 5
    }))

    // Map UI font family name to font TTF filename
    const fontMapping = {
      'Montserrat': 'Montserrat-ExtraBold.ttf',
      'Anton': 'Anton-Regular.ttf',
      'Bebas Neue': 'BebasNeue-Regular.ttf',
      'Poppins': 'Poppins-ExtraBold.ttf',
      'Inter': 'Inter-Bold.ttf',
    }
    const matchedServerFont = availableFonts.find((f) => {
      const fam = f.replace(/\.(ttf|otf)$/i, '').replace(/-(Regular|Bold|ExtraBold)$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2')
      return f === fontFamily || fam === fontFamily
    })
    const resolvedFontFile = matchedServerFont || fontMapping[fontFamily] || (fontFamily.endsWith('.ttf') ? fontFamily : 'Montserrat-ExtraBold.ttf')

    const payload = {
      video_path: videoPath,
      shuffle: isShuffle,
      layout: webcamSplit ? 'streamer_split' : fallbackLayout,
      aspect_ratio: aspectRatio,
      streamer_layout_enabled: webcamSplit,
      cam_placement: camPlacement,
      streamer_mode: streamerMode,
      manual_cam_box: streamerMode === 'manual' ? manualCamBox : null,
      manual_game_box: streamerMode === 'manual' ? manualGameBox : null,
      engine_architecture: engineArch,
      n_clips: clipCount,
      max_duration: maxDuration,
      clip_margin: clipMargin,
      font_file: resolvedFontFile,
      font_size: fontSize,
      primary_color: primaryColor,
      active_color: activeColor,
      emphasis_color: emphasisColor,
      stroke_color: strokeColor,
      rotation_angle: rotationAngle,
      random_flip: randomFlip,
      bg_mode: bgMode,
      auto_detect_emphasis: autoEmphasis,
      selected_track_id: ostSelect,
      music_level_db: musicLevel,
      effects_flash: fxFlash,
      effects_progress: fxProgress,
      hook_zoom: fxZoom ? 1.12 : 1.0,
      effects_config: effectsConfig,
      promo_config: promoConfig
    }

    try {
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      await res.json()
      pollStatus()
    } catch (err) {
      alert("Failed to start generation: " + err)
      setGenerationState(prev => ({ ...prev, status: 'error', stage: 'Failed to start' }))
    }
  }

  // Stop Generation Dispatcher
  const stopClipping = async () => {
    try {
      setGenerationState(prev => ({
        ...prev,
        stage: 'Stopping clipping process...'
      }))
      await fetch('/api/stop', { method: 'POST' })
    } catch (err) {
      console.error("Failed to stop generation:", err)
    }
  }

  // Status Poller
  const pollStatus = () => {
    stopPolling()
    pollIntervalRef.current = setInterval(async () => {
      try {
        const res = await fetch('/api/status')
        const status = await res.json()

        setGenerationState({
          status: status.status,
          stage: status.stage,
          progress: status.progress,
          logs: status.logs || []
        })

        if (status.status === 'completed' || status.status === 'error' || status.status === 'cancelled') {
          stopPolling()
          if (status.status === 'completed') {
            loadGallery()
          }
        }
      } catch (e) {
        console.error(e)
      }
    }, 1000)
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--color-bg)] text-[var(--color-text)] font-sans">
      {/* Fixed Left Sidebar */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenCaptionPlayground={() => setIsCaptionPlaygroundOpen(true)}
        onOpenOstModal={() => {setPanel("Audio"); setActiveTab("shorts")}}
        onOpenYouTubeModal={() => setIsYouTubeOpen(true)}
        onOpenProjectsModal={() => setIsNewProjectOpen(true)}
      />

      {/* Main Workspace Column */}
      <div className="flex-1 flex flex-col overflow-hidden relative">
        {/* Compact Top Navigation Header */}
        <Header
          colorTheme={colorTheme}
          setColorTheme={setColorTheme}
          themeMode={themeMode}
          setThemeMode={setThemeMode}
          engineArch={engineArch}
          onOpenSettings={() => setIsSettingsOpen(true)}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
        />

        {/* Studio Body: Shorts Studio, Custom Clipper, or Long-Form Studio */}
        {activeTab === 'longform' ? (
          <LongFormStudio
            onOpenNewProject={() => setIsNewProjectOpen(true)}
            onOpenCaptionPlayground={() => setIsCaptionPlaygroundOpen(true)}
          />
        ) : activeTab === 'custom' ? (
          <CustomClipper
            videoPath={videoPath}
            setVideoPath={setVideoPath}
            sourceFileName={sourceFileName}
            setSourceFileName={setSourceFileName}
            onOpenLocalVideos={() => setIsLocalVideosOpen(true)}
            aspectRatio={aspectRatio}
            setAspectRatio={setAspectRatio}
            fallbackLayout={fallbackLayout}
            setFallbackLayout={setFallbackLayout}
            webcamSplit={webcamSplit}
            setWebcamSplit={setWebcamSplit}
            camPlacement={camPlacement}
            setCamPlacement={setCamPlacement}
            streamerMode={streamerMode}
            setStreamerMode={setStreamerMode}
            manualCamBox={manualCamBox}
            setManualCamBox={setManualCamBox}
            manualGameBox={manualGameBox}
            setManualGameBox={setManualGameBox}
            availableFonts={availableFonts}
            fontFamily={fontFamily}
            setFontFamily={setFontFamily}
            fontSize={fontSize}
            setFontSize={setFontSize}
            primaryColor={primaryColor}
            setPrimaryColor={setPrimaryColor}
            activeColor={activeColor}
            setActiveColor={setActiveColor}
            emphasisColor={emphasisColor}
            setEmphasisColor={setEmphasisColor}
            strokeColor={strokeColor}
            setStrokeColor={setStrokeColor}
            rotationAngle={rotationAngle}
            setRotationAngle={setRotationAngle}
            randomFlip={randomFlip}
            setRandomFlip={setRandomFlip}
            bgMode={bgMode}
            setBgMode={setBgMode}
            strokeWidth={strokeWidth}
            setStrokeWidth={setStrokeWidth}
            autoEmphasis={autoEmphasis}
            setAutoEmphasis={setAutoEmphasis}
            ostSelect={ostSelect}
            setOstSelect={setOstSelect}
            musicLevel={musicLevel}
            setMusicLevel={setMusicLevel}
            fxFlash={fxFlash}
            setFxFlash={setFxFlash}
            fxProgress={fxProgress}
            setFxProgress={setFxProgress}
            fxZoom={fxZoom}
            setFxZoom={setFxZoom}
            effectsConfig={effectsConfig}
            setEffectsConfig={setEffectsConfig}
            promoConfig={promoConfig}
            setPromoConfig={setPromoConfig}
            onOpenCaptionPlayground={() => setIsCaptionPlaygroundOpen(true)}
            onOpenPromoPlayground={() => setIsPromoPlaygroundOpen(true)}
            galleryProjects={galleryProjects}
            onRefreshGallery={loadGallery}
          />
        ) : (
          <ShortsStudio
            videoPath={videoPath}
            setVideoPath={setVideoPath}
            sourceFileName={sourceFileName}
            setSourceFileName={setSourceFileName}
            onOpenLocalVideos={() => setIsLocalVideosOpen(true)}
            aspectRatio={aspectRatio}
            setAspectRatio={setAspectRatio}
            clipCount={clipCount}
            setClipCount={setClipCount}
            maxDuration={maxDuration}
            setMaxDuration={setMaxDuration}
            clipMargin={clipMargin}
            setClipMargin={setClipMargin}
            fallbackLayout={fallbackLayout}
            setFallbackLayout={setFallbackLayout}
            webcamSplit={webcamSplit}
            setWebcamSplit={setWebcamSplit}
            camPlacement={camPlacement}
            setCamPlacement={setCamPlacement}
            streamerMode={streamerMode}
            setStreamerMode={setStreamerMode}
            manualCamBox={manualCamBox}
            setManualCamBox={setManualCamBox}
            manualGameBox={manualGameBox}
            setManualGameBox={setManualGameBox}
            availableFonts={availableFonts}
            fontFamily={fontFamily}
            setFontFamily={setFontFamily}
            fontSize={fontSize}
            setFontSize={setFontSize}
            primaryColor={primaryColor}
            setPrimaryColor={setPrimaryColor}
            activeColor={activeColor}
            setActiveColor={setActiveColor}
            emphasisColor={emphasisColor}
            setEmphasisColor={setEmphasisColor}
            strokeColor={strokeColor}
            setStrokeColor={setStrokeColor}
            rotationAngle={rotationAngle}
            setRotationAngle={setRotationAngle}
            randomFlip={randomFlip}
            setRandomFlip={setRandomFlip}
            bgMode={bgMode}
            setBgMode={setBgMode}
            strokeWidth={strokeWidth}
            setStrokeWidth={setStrokeWidth}
            autoEmphasis={autoEmphasis}
            setAutoEmphasis={setAutoEmphasis}
            ostSelect={ostSelect}
            setOstSelect={setOstSelect}
            musicLevel={musicLevel}
            setMusicLevel={setMusicLevel}
            fxFlash={fxFlash}
            setFxFlash={setFxFlash}
            fxProgress={fxProgress}
            setFxProgress={setFxProgress}
            fxZoom={fxZoom}
            setFxZoom={setFxZoom}
            effectsConfig={effectsConfig}
            setEffectsConfig={setEffectsConfig}
            onTriggerClipping={triggerClipping}
            onStopClipping={stopClipping}
            generationState={generationState}
            onOpenCaptionPlayground={() => setIsCaptionPlaygroundOpen(true)}
            promoConfig={promoConfig}
            setPromoConfig={setPromoConfig}
            onOpenPromoPlayground={() => setIsPromoPlaygroundOpen(true)}
            panel={panel} setPanel={setPanel}
            onOpenYouTubeModal={() => setIsYouTubeOpen(true)}
            galleryProjects={galleryProjects}
            activeProjectIdx={activeProjectIdx}
            setActiveProjectIdx={setActiveProjectIdx}
            activeClip={activeClip}
            setActiveClip={setActiveClip}
            onRefreshGallery={loadGallery}
          />
        )}
      </div>

      {/* Slide-Over and Dialog Modals */}
      <SettingsSidebar
        open={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        engineArch={engineArch}
        setEngineArch={setEngineArch}
      />

      <NewProjectModal
        open={isNewProjectOpen}
        onClose={() => setIsNewProjectOpen(false)}
        onSubmitSuccess={() => setActiveTab('longform')}
      />

      <CaptionPlaygroundModal
        open={isCaptionPlaygroundOpen}
        onClose={() => setIsCaptionPlaygroundOpen(false)}
        currentStyle={{
          fontFamily,
          fontSize,
          rotationAngle,
          randomFlip,
          primaryColor,
          activeColor,
          emphasisColor,
          strokeColor,
          strokeWidth,
          bgMode
        }}
        onApplyStyle={async (style) => {
          setFontFamily(style.fontFamily)
          setFontSize(style.fontSize)
          setRotationAngle(style.rotationAngle)
          if (style.randomFlip !== undefined) setRandomFlip(style.randomFlip)
          setPrimaryColor(style.primaryColor)
          setActiveColor(style.activeColor)
          setEmphasisColor(style.emphasisColor)
          setStrokeColor(style.strokeColor)
          setStrokeWidth(style.strokeWidth)
          setBgMode(style.bgMode)

          // Persist style to backend config.yaml so it survives reloads
          const fontMap = {
            'Montserrat': 'Montserrat-ExtraBold.ttf',
            'Anton': 'Anton-Regular.ttf',
            'Bebas Neue': 'BebasNeue-Regular.ttf',
            'Poppins': 'Poppins-ExtraBold.ttf',
            'Inter': 'Inter-Bold.ttf'
          }
          const ttf = fontMap[style.fontFamily] || (style.fontFamily.endsWith('.ttf') ? style.fontFamily : 'Montserrat-ExtraBold.ttf')
          try {
            await fetch('/api/captions/save-style', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                font_file: ttf,
                font_size: style.fontSize,
                primary_color: style.primaryColor,
                active_color: style.activeColor,
                emphasis_color: style.emphasisColor,
                stroke_color: style.strokeColor,
                stroke_width: parseInt(style.strokeWidth) || 2,
                rotation_angle: style.rotationAngle,
                random_flip: style.randomFlip,
                bg_mode: style.bgMode,
                auto_detect_emphasis: autoEmphasis
              })
            })
          } catch (e) {
            console.error("Failed to persist caption style:", e)
          }
        }}
      />

      <LocalVideosModal
        open={isLocalVideosOpen}
        onClose={() => setIsLocalVideosOpen(false)}
        onSelectVideo={(path, name) => {
          setVideoPath(path)
          setSourceFileName(name)
        }}
      />

      <YouTubeModal
        open={isYouTubeOpen}
        onClose={() => setIsYouTubeOpen(false)}
        clip={activeClip}
      />

      <PromoPlaygroundModal
        open={isPromoPlaygroundOpen}
        onClose={() => setIsPromoPlaygroundOpen(false)}
        promoConfig={promoConfig}
        onApplyPromoConfig={setPromoConfig}
        aspectRatio={aspectRatio}
        availableFonts={availableFonts}
      />
    </div>
  )
}
