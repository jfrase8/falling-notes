import type { ReactNode } from 'react'
import {
  Button,
  ColorArea,
  ColorField,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  ColorThumb,
  Dialog,
  DialogTrigger,
  Input,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  SliderTrack,
  Switch,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  TooltipTrigger,
  type Key,
} from 'react-aria-components'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h2 className="section-title">{title}</h2>
      {children}
    </section>
  )
}

/** Label column + control column, so every control in the panel lines up. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field-row">
      <span className="field-label">{label}</span>
      <div className="field-control">{children}</div>
    </div>
  )
}

const ICON_PATHS = {
  close: 'M4 4l8 8M12 4l-8 8',
  up: 'M4 10l4-4 4 4',
  down: 'M4 6l4 4 4-4',
}

export function Icon({ name }: { name: keyof typeof ICON_PATHS }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path d={ICON_PATHS[name]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Icon-only button with a tooltip. */
export function IconButton({
  label,
  onPress,
  isDisabled,
  children,
}: {
  label: string
  onPress: () => void
  isDisabled?: boolean
  children: ReactNode
}) {
  return (
    <TooltipTrigger delay={400} closeDelay={0}>
      <Button className="icon-btn" aria-label={label} onPress={onPress} isDisabled={isDisabled}>
        {children}
      </Button>
      <Tooltip className="tip" offset={6}>
        {label}
      </Tooltip>
    </TooltipTrigger>
  )
}

/** One-of-several choice rendered as a segmented control. */
export function Segmented<K extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: K
  onChange: (value: K) => void
  options: { id: K; label: ReactNode; isDisabled?: boolean }[]
}) {
  return (
    <ToggleButtonGroup
      className="segmented"

      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        const [next] = keys
        if (next !== undefined) onChange(next as K)
      }}
    >
      {options.map((o) => (
        <ToggleButton key={o.id} id={o.id} className="segment" isDisabled={o.isDisabled}>
          {o.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

export function Toggle({
  isSelected,
  onChange,
  children,
  label,
}: {
  isSelected: boolean
  onChange: (v: boolean) => void
  /** Visible label; omit it and pass `label` for a bare switch. */
  children?: ReactNode
  label?: string
}) {
  return (
    <Switch className={children ? 'switch' : 'switch bare'} isSelected={isSelected} onChange={onChange} aria-label={label}>
      {children && <span className="switch-label">{children}</span>}
      <span className="switch-track" aria-hidden>
        <span className="switch-knob" />
      </span>
    </Switch>
  )
}

export function SelectField<K extends string>({
  label,
  value,
  onChange,
  options,
  isDisabled,
}: {
  label: string
  value: K
  onChange: (value: K) => void
  options: { id: K; label: string }[]
  isDisabled?: boolean
}) {
  return (
    <Select
      className="select"
      aria-label={label}
      value={value}
      isDisabled={isDisabled}
      onChange={(k: Key | null) => k !== null && onChange(k as K)}
    >
      <Button className="select-btn">
        <SelectValue />
        <span className="chevron" aria-hidden>
          ▾
        </span>
      </Button>
      <Popover className="popover" offset={4}>
        <ListBox className="listbox">
          {options.map((o) => (
            <ListBoxItem key={o.id} id={o.id} className="option">
              {o.label}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  )
}

/** Swatch button that opens a color picker (saturation/brightness area, hue strip, hex field). */
export function ColorButton({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  return (
    <ColorPicker value={value} onChange={(c) => onChange(c.toString('hex'))}>
      <DialogTrigger>
        <Button className="swatch-btn" aria-label={label}>
          <ColorSwatch className="swatch" />
        </Button>
        <Popover className="popover color-popover" offset={6}>
          <Dialog className="color-dialog" aria-label={label}>
            <ColorArea className="color-area" colorSpace="hsb" xChannel="saturation" yChannel="brightness">
              <ColorThumb className="color-thumb" />
            </ColorArea>
            <ColorSlider className="color-slider" colorSpace="hsb" channel="hue" aria-label="Hue">
              <SliderTrack className="color-slider-track">
                <ColorThumb className="color-thumb" />
              </SliderTrack>
            </ColorSlider>
            <ColorField className="color-field" aria-label="Hex color">
              <Input className="text-input" />
            </ColorField>
          </Dialog>
        </Popover>
      </DialogTrigger>
    </ColorPicker>
  )
}
