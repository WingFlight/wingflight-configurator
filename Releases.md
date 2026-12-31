# 0.0.48

Use with the 0.0.48 firmware (MSP API 22.17, unchanged).
Remove RATE mode and the stick rates in deg/s from the Modes, Profiles, Rates and Receiver tabs and the Setup Wizard: every model flies DAMPED, and Rates shows Throw and Expo. The stored rates are kept and can be set in the CLI (roll_rc_rate, pitch_rc_rate, yaw_rc_rate).
Remove the XA flying style from the Setup Wizard; it differed from 3D only in its rates.
Leave RATE lines out when restoring an older backup, with a warning first. Trim Capture lines are kept.
Add a DAMPED lock knob to the Setup Wizard's Gain step: off fully down, 50% centered, 100% fully up. The strength saved in the PID profile is left alone.
Show the DAMPED lock knob as a direct 0 to 100%, as in the 0.0.48 firmware.
Remove the Balance servos section from the Servos tab and the servo curves from the Curves tab. Mixer and gain curves stay.
Fix ESC Programming always timing out on the Virtual FC.

# 0.0.47

Use with the 0.0.47 firmware (MSP API 22.17); older firmware is not supported. Before you update a model, read https://doc.wingflight.org/getting-started/upgrading-to-damped/.
Add the DAMPED base mode and the RATE switch, replacing TRADITIONAL: gyro authority, I-term stick limit and a RATE switch per axis on the Profiles tab.
Translate a backup from 0.0.46 or earlier when restoring it: throws, expo and F gain are converted, saved servo trims move into the servo centers, and the flight mode becomes DAMPED. A checklist of the radio trim changes has to be confirmed before the flasher restores it.
Change the Rates tab to show Throw, Rate in deg/s and one shared Expo per axis together, with a clearer curve chart. Shape is gone, and Rate is hidden while RATE is not assigned on the Modes tab.
Replace servo trim and Auto Trim with Trim Capture.
Add the DAMPED lock to Flight Feel on the Profiles tab, with its live strength, and as an adjustment.
Add bidirectional (4D) setup: throttle mode and reversing on the Receiver tab, bidirectional ESC notes on the Motors tab, and throttle, gimbal and 4D flying style steps in the Setup Wizard. Backups from the 4D test builds are translated.
Raise the master gain limit to 300%, and give new Setup Wizard gain knobs a range of 0 to 180% (90% at center). Existing knobs keep theirs.

# 0.0.46

Use with the 0.0.46 firmware (MSP API 22.16); the 0.0.43 to 0.0.45 firmware works too.
Add an XA flying style to the Setup Wizard: roll 800, pitch 650, yaw 625 deg/s at 60% expo, so full stick reaches full surface throw in MANUAL and with the gyro gain turned down.
Add a landing gear option to Model setup: retracts on a switch (CH6) and a nose or tail wheel steered by the rudder stick. Both come straight from the radio, the Setup Wizard leaves them out of its surface steps, and their servos are named GEAR and STEER.
Stop modes and adjustments being saved with the channel on AUTO, which left them without a switch and without a warning.

# 0.0.45

Use with the 0.0.45 firmware (MSP API 22.16); the 0.0.43 and 0.0.44 firmware works too.
Add a Stick center card to the Setup Wizard's Receiver step: Detect averages the centered sticks and sets rc_center, refuses when a stick moves, and names the axis whose trim is off.
Add Goosky to the ESC telemetry protocols, and a Goosky entry in ESC Programming (the AM32 module under Goosky's name).
Show 980us as the Motor Off default, as in the 0.0.45 firmware.
Give the Virtual FC per-profile battery capacities and a pack state that follows the active profile.
Fix the web Configurator and PR previews not deploying since 25 Nov.

# 0.0.44

Version bump for release alignment; no configurator-relevant changes this cycle.

# 0.0.43

Use with the 0.0.43 firmware (MSP API 22.16); the 0.0.42 firmware works too, without servo names and F.Bus wiring detection.
Add servo names: a Name column on the Servos tab, and each servo's name on the Mixer tab, in Servo Override and Balance, and in the Setup Wizard. The mixer wizards and the Setup Wizard's Airframe step name the servos they assign (L AIL, ELEV, RUDDER...). Hidden on firmware without names.
Add a Balance servos section to the Servos tab, like Ethos Balance channels: up to four servos on one surface, each servo's balance curve graphed, with hold at a point, nudging, 2/5/9 points per curve and a sweep.
Add a Servo bus step to the Setup Wizard for F.Bus and SBUS output: the port, the protocol and the channel count, how many F.Bus devices answer, and Detect wiring with the 0.0.43 firmware.
Add PWM ESC calibration and a spin test per motor to the Setup Wizard's Motor step.
Add the SRXL2 ESC port to the Setup Wizard's Motor step: choosing SRXL2 asks which serial port the ESC is plugged into and sets it up. The Motors tab no longer saves SRXL2 without an SRXL2 ESC port, and says how Castle Link is wired.
Add radio setup guides, with Ethos screenshots, to the Setup Wizard's gain knob and mode switch steps.
Add handing control back and forth in remote support: the pilot can take control and give it back, the supporter can hand it over or ask for it back, and requests show as cards with a chime.
Change a mixer rule started from the blank row to start at weight 1000, as Add Rule does, instead of 0.
Change the Motors tab to hide ESC half duplex and pin swap when ESC telemetry is F.BUS, where they have no effect.
Fix a save during a Setup Wizard wiring trial storing the wiring under trial, an edit made while a save ran being lost, and a protocol change during ESC calibration leaving full throttle held.

# 0.0.42

Support the 0.0.42 firmware (MSP API 22.16), which is now required; older firmware is refused.
Rework the Servos tab for the firmware's 24 servos: one table for PWM and bus servos, with a note saying which servos are on the bus. The clone switch and the per-servo Rate column are gone; one PWM update rate (Standard 50Hz or High speed 333Hz) replaces them.
Change the servo limits to the firmware's: center 1000 to 2000, signal 880 to 2159, Min up to 0 and Max from 0. The Servos tab no longer warns about wide or narrow Min/Max or an unusual Scale, which the setup wizard sets on purpose.
Change the setup wizard to cover every servo in use and to set the one PWM rate; the narrow-band servo type is removed. Its Throws and Travel check steps measure against the travel the output can really use at the current center, with the saved trim counted, and show a side with no travel as clipping.
Change restoring a backup made before 0.0.42 to leave out the lines for servo 9 and above, which meant a different servo then, and to log how many were left out.
Change the SRXL2 Motor 2 Channel choices to Off and 2 to 32, following the firmware.
Add a note on the GPS and GPS Navigation tabs when the GPS provider can't navigate (NMEA, FBUS or CRSF).
Fix the Thrust Vector tab staying on the old profile when a switch changes the TV profile.
Add the FBUS debug mode name.

# 0.0.41

Support the 0.0.41 firmware (MSP API 22.15).
Add the SRXL2 ESC settings to the Motors tab: SRXL2 Motor 2 Channel under the motor protocol in the Throttle box for dual-motor Smart ESCs, and SRXL2 Telemetry Interval under the ESC telemetry protocol. Both show only when the protocol is SRXL2 and need the 0.0.41 firmware; older firmware hides them.

# 0.0.40

Support the 0.0.40 firmware (MSP API 22.15).

# 0.0.39

Support the 0.0.39 firmware (MSP API 22.15).
Add a second backup receiver: assign a port Receiver: Backup 2 and a Backup Receiver 2 box appears on the Receiver tab with its own protocol, wiring switches and wiring detect. The Active Source badges name the backup in control, and each channel bar shows a meter per backup.
Group the Ports tab functions: core functions, receivers in failover order (Receiver: Primary, Backup 1, Backup 2), Telemetry, ESC (Telemetry, SRXL2) and Bus (S.BUS Output, F.BUS Master, S.PORT Master, CRSF Sensors). The receiver boxes are now Primary Receiver and Backup Receiver 1 and 2.
Describe the GOVERNOR arming-disable flag as the governor switch being on.
Default the virtual flight controller's motor PWM to 50 Hz, matching the firmware.

# 0.0.38

Support the 0.0.38 firmware (MSP API 22.15).
Add remote support: someone can help you with your flight controller from their own configurator, for settings, the CLI and flashing. Open Remote Support at the bottom of the menu. Share and give them the session code, and watch their screen until the session ends; or join with a pilot's code and connect to their port, listed as "Remote - ...". It works in the desktop and web app; sharing from the web app needs Chrome or Edge. Sessions are end-to-end encrypted, and Kill connection ends them at any time.
Stop the motors and release every servo and mixer override when the Servos or Mixer tab closes, on Disconnect and when the app closes. Overrides left behind used to hold the servos where the tab left them and block arming.
Flash and remap the FrSky Aegis Lite: the flasher writes the Wingflight loader and the firmware in two DFU stages and explains when the loader needs updating, erase chip wipes the board's whole flash and config, Remap FC and the Ports tab name its ports (S1-S8, S9 (TLM), C1, C2), and Remap FC shows it as an FrSky board.
Remove the GPS feature switch: the GPS tab shows whenever a port can carry GPS, and GPS Nav and the GPS speed rows show when the GPS source matches its port. Saving still sets the old feature bit for older firmware.
Add GPS diagnostics to the GPS tab: port, pins, state, counters and a hint, with a short status badge (0.0.38 firmware).
Offer only the GPS baud rates the firmware supports (9600 to 115200).
Show live FBUS/S.Port sensor readings (GPS, current, cells, ESC/RPM, XACT servos) on the FBUS Sensors tab.
Show the Thrust Vector tab again on Intermediate and Advanced.
Setup Wizard: offer PWM, DShot150 and DShot300 on the Motor step, with every other protocol under Other. DShot150 is no longer treated as a bidirectional DShot RPM source, and choosing it turns bidirectional DShot off.
Keep the header sensor icons up to date while connected.
Fix the web app running the previous build's code, or showing new text as raw keys, right after an update.

# 0.0.37

Support the 0.0.37 firmware (MSP API 22.14). Flashing keeps your settings, except the Thrust Vector profiles, which reset to the new defaults.
Always show the Thrust Vector tab and the mixer wizard's Thrust Vector options, and stop the wizards setting the old THRUST_VECTOR feature. The Virtual FC's TV Hold gain matches the new default of 45.
Show FBUS and F.Port2 as one receiver option, FrSky FBUS, for the receiver and the backup RX. The firmware finds the speed itself.

Flash DIY boards with no published target from the flasher wizard: Detect picks the MCU's entry in a new Custom group, and "Read hardware config from board" takes the board's hardware setup from its CLI.
Keep the AM32 30° timing advance in ESC Programming: it showed as 22.5° and saving lowered it. Fix the Timing field showing blank and saving 0°.
Fix the ESC 4-way target select timing out.
Fix the Configurator hanging, for example in the flasher backup, after a failed serial send. It now disconnects.

# 0.0.36

Support the 0.0.36 firmware (MSP API 22.14). Flashing keeps your settings, except the Thrust Vector profiles, which reset to the new defaults.
Show Effective PID Gains on the Thrust Vector tab, following live adjustments on 0.0.36 firmware.
Show the live Master Gain on the Thrust Vector tab while an adjustment drives it, and stop the adjustment badges overlapping the next column.
Link the servo Rate across servos that share a hardware timer: changing one sets all of them, and notes name the shared servos and any servo running at another rate than set. Remove the old S1-S3 rate warning.
Match the Virtual FC's Thrust Vector profiles to the new firmware defaults.

# 0.0.35

Support the 0.0.35 firmware (MSP API 22.14). Flashing keeps your settings.
Set the FBUS mux output modes (PWM, FBUS, DShot) in the Remap tab on STM32F7X2M boards such as the RF007 V3, with a warning where the firmware would fall back to PWM. The Ports tab and Setup Wizard lock the UART the mux uses.
Program XACT servos one FBUS mux output at a time, without rewiring: pick an output in the XACT tab, or Auto program every FBUS output to fixed IDs and channels with a 180° range. Each write is read back in full, outputs whose servos now share an ID are shown, and outputs with nothing connected can be set to PWM.
Give the RF007 V3 its own pinout in the Remap tab.
Fix flashing a Wingflight target config dropping its serial port and receiver setup.
Replace Expert Mode with Beginner, Intermediate and Advanced levels. Beginner makes the Setup Wizard the main tool with a short tab list; Intermediate and Advanced match Expert Mode off and on. Existing settings carry over; fresh installs start on Beginner.
Install each release line side by side on desktop, Android and the web; snapshots keep replacing one another until 1.0. Web builds work offline and can be installed again.
Update the Profiles tab's Effective PID Gains as you edit, before saving.
Name the servo, its type and the value to set in the Servos tab's Limits and Scales warnings, and warn on 760 us servo travel beyond +-250.
Add an Ethos guide with screenshots to the Setup Wizard's "A channel per trim" choice.
Describe servos 1-4 as aileron, elevator and rudder servos instead of helicopter cyclic and tail servos.
Fix startup stopping, with Connect never working, when the port list is empty.

# 0.0.34

Support the 0.0.34 firmware (MSP API 22.14). Flashing keeps your settings.
Show and edit each servo's saved trim in the Servos tab's Trim column (0.0.34 firmware). It is read-only while a Servo Trim adjustment drives it, showing the trim in use, and on bus servos cloned from a PWM servo, which show that servo's trim. Clear trims and Move trims into Center act per table.
Add a third trim choice to the Setup Wizard: all the radio's trim buttons on one spare channel, read by stepped Servo Trim ranges, with a step-by-step radio guide (Ethos screenshots) and a live check of each button.
Show full-stick travel against Min/Max on every servo in the Servos tab's Signal column, counting servo balance curves and the saved trim, with a warning on a side that reaches its limit before full stick. A cloned bus servo that stops short says whether its trim or its Scale is the cause.
Set up flap servos in the Setup Wizard (center, direction and end points), and let flaps follow the ailerons on a 4-servo wing.
Warn in model setup when the board has too few servo outputs for the chosen layout.
Rename Axis Gain to Axis Throw on the Mixer tab.
Lay out the mixer rule list for narrow screens. A rule's Speed now steps by 1 ms, and Reverse is greyed out at zero weight.
Hide the GPS Speed (SPA) settings while the GPS feature is off, and put the Speed curve and its range on one line.

# 0.0.33

Support the 0.0.33 firmware (MSP API 22.14). Flashing keeps your settings.
Hold the model in the firmware's SETUP state for the whole Setup Wizard on 0.0.33 firmware. Forced ANGLE and PASSTHROUGH, servo overrides and the Limits step's end-stop probe stay in the FC's RAM and lapse within 3 s if the app closes or the cable is pulled, so they can no longer be saved by mistake, and the Limits step no longer widens the stored servo limits. Older firmware keeps the previous behaviour, without forced modes.
Name the raw-stick mode PASSTHROUGH and GYRO OFF MANUAL, matching the firmware, and show the OVERRIDE arming-disabled reason as SETUP.

Add flaperons as a third flap option in the mixer setup, for conventional airframes with independent ailerons: the AUX1 flap channel droops both ailerons together. The Setup Wizard counts flap travel when it checks a surface for clipping.
Warn CRSF users on the Receiver tab, the Setup Wizard's receiver step and the mixer setup's Flaps section that ExpressLRS needs the Full Res 16ch Rate/2 switch mode, because Wingflight uses channel 5 (AUX1) as a normal channel.
Warn about MANUAL as well as PASSTHROUGH on the Setup Wizard's direction and gyro steps, naming the mode that is on: on older firmware either one stops the direction check moving the surfaces.

# 0.0.32

Support the 0.0.32 firmware (MSP API 22.13). The firmware update resets every PID, thrust-vector and rate profile to defaults, so note your tune and rates before flashing.
Give the Setup Wizard's flying styles per-axis rates, pitch and yaw lower than roll: Trainer 150/120/90, Sport 250/200/150 (the firmware defaults), 3D 500/400/300 deg/s. Each card lists all three.
Narrow the Setup Wizard's gain knob to 0-150% master gain: fully down still turns the stabilizer off, center is 75%.

# 0.0.31

Support the 0.0.31 firmware (MSP API 22.13). The firmware update resets every PID and thrust-vector profile to defaults, so note your tune before flashing.
Add a Setup Wizard tab that walks a new model through sensors and level, receiver, airframe, servo type, motor, ESC telemetry, surface centres, control direction, binding limits, throws, travel, gyro direction, trim and gain knobs, mode switches and flying style.
Add the Prop-Hang Relax settings (strength, angle, fade-out) under PID Settings, and the PROP_HANG debug mode to the Blackbox list.
Limit master gain to 0-200% on the Profiles, Thrust Vector and Adjustments tabs (was 25-1000%). 0% turns the stabilizer off on that axis.
Show the new default P and I gains and snap relax hold in the Virtual FC, and say that snap relax covers yaw.
Match the firmware's GPS nav defaults: bearing gain 120, throttle 65%.
Add the Remap FC tab.
Let the CLI be left with exit or save when connected to the Virtual FC.
Keep the browser from translating the page back to another language after a language switch.

Group development builds by pull request on the web landing page, and publish previews of pull requests labelled "preview".

# 0.0.30

Support MSP API 22.13 (0.0.30 firmware). The firmware update resets every PID and thrust-vector profile to defaults, so note your tune before flashing.
Add the Snap Relax settings (strength, stick threshold, entry window, fade-out) under PID Settings in Expert Mode.
Add Angle Mode damping to the Angle panel.
Show PASSTHROUGH as SETUP and MANUAL as GYRO OFF. SETUP is no longer hidden behind Expert Mode, since surface throws are set there.
Remove the Auto Hover and Horizon settings, matching the firmware.
Show that throttle (TPA) and GPS speed (SPA) attenuation now scale F and B too, floored at 25%, in Effective PID Gains and the help text.
Keep servo Min/Max as typed, and show how far each servo can actually travel at its center.
Add the GAIN_ATTEN and SNAP_RELAX debug modes to the Blackbox list.

Show only the modes in use on the Modes tab, and add others from a grouped, searchable picker. Adjustments work the same way: pick the function first, and the cards sit under collapsible groups.
Add the Smart Fuel alert level (landing reserve) to the Power tab.
Add an allow-arming-without-GPS-fix switch to the GPS Nav tab.
Label the GPS heading telemetry sensor GPS Course.
Fix the LED strip mode colours editing the wrong slots (Angle edited the Rescue colours).
Keep each web build's caches separate, so moving between web versions can't break the firmware list.
Fix the unsupported-browser banner never showing, the web port's receive meter reading 0%, and the flasher sticking when the FC ignores the reboot-to-bootloader request.

# 0.0.29

Support MSP API 22.10 (0.0.29 firmware). The firmware update resets every PID and thrust-vector profile to defaults, so note your tune before flashing.
Rename the Master Gains panel to Flight Feel on Profiles and Thrust Vector, with per-axis Master Gain, I-Term Decay and I-Term Relax columns and the Throttle (TPA) row always shown. A plain-language guide beside the table says what each one feels like and which way to turn it.
Set I-term decay time per axis in 0.01 s steps (0.01-1.00 s), and I-term relax as a per-axis 1-10 score (higher = less bounce-back). The relax on/off switch and type are gone because relax is always on, and the relax level is shown under PID Settings. Adjustment functions 114-125 use the same names.
Add a Gain Curves panel in Expert Mode (Profiles and Thrust Vector) to assign gain curves, including the new thrust-vector curves. Flight Feel shows a CURVE badge on any gain a curve is shaping. Expert Mode panels now sit below the main ones.
Add GPS speed attenuation (SPA): a Speed row on Flight Feel, the Speed curve and speed range (km/h) on Gain Curves, and TPA x SPA in the Effective PID Gains preview.
Set the F gain minimum to 50 on the PID gains table, matching the firmware.
Fix the Blackbox debug mode list labelling every mode from SBUS on two slots off. Unused placeholder modes are hidden unless the FC is set to one.

Complete the Virtual FC with firmware defaults and per-profile storage, and offer it on the web build as "Virtual Mode (Demo)". It stays out of USB detection, flashing and auto-connect.
Fix flashing into DFU: wait up to 10 s for the DFU device after the reboot instead of checking once, never open the board's disappearing COM port, and never leave the flasher locked. If DFU never appears, say so and point at the driver fixer.
Fix Update Firmware and the Flash button from CLI fallback mode, and hide the flasher's "No serial port selected yet" prompt while a flash is in progress.
Explain that DFU flashing needs Chrome, Edge or Opera in browsers without WebUSB, such as Firefox.
Show SD card capacity and free space in the header storage bar on boards without onboard flash.
Replace leftover Rotorflight and multirotor wording on the Welcome page and in the setup and GPS help.

# 0.0.28

Add the firmware's SYSTEM_STATUS (120) and SYSTEM_CONFIG (121) packed status sensors to the telemetry sensor picker's STATUS group for CRSF and S.Port, and remove the sensors the 0.0.28 firmware dropped: arming flags (90), PID/rates/battery/LED profile (95-98), TV profile (118) and GPS fix type (119).
IMPORTANT: updating the firmware keeps the model's saved telemetry sensor selection, which does not include SYSTEM_STATUS and SYSTEM_CONFIG, and the 0.0.28 Lua suites need them. After flashing, select them in the telemetry sensor picker, or run this in the CLI and save:
set telemetry_sensors = 3,4,5,6,15,43,50,52,58,59,60,89,91,99,120,121
New and reset configs use this list by default, with telemetry enabled, custom CRSF telemetry and SmartFuel in current mode.

Support 24 RC channels and 24 bus servos (MSP API 22.5): the Receiver and Status tabs show up to 24 channels, mixer inputs CH #19-#24 are inputs 30-35, and bus servos 19-24 are mixer outputs 31-36. Configuration requires MSP API 22.5 (0.0.28 firmware).
Add F.Bus and SBUS output channel count selectors to the Servos tab's Bus Servo Configuration section, each shown when a port has that output assigned. The bus servo table lists as many servos as the configured output drives (the larger count when both run).
Fix the Receiver tab's backup receiver section only showing when a CRSF Sensors port was configured.
Fix the GPS map not rendering in browser builds, and clarify the FBUS GPS unknown satellite count display.

Connect to and flash flight controllers shared through the Wingflight Remote Support tool (desktop build only). Remote ports are listed as "Remote - <name>".

# 0.0.27

Split the Receiver tab's Roll/Pitch Deadband into separate Roll Deadband and Pitch Deadband. Requires matching firmware (MSP_RC_CONFIG layout change); the firmware update resets the Channel Range settings to defaults.
Hide the GHOST, CPPM, FrSky Hub, MAVLink and LTM options, which the firmware no longer compiles in.

Add a type-to-filter search to the adjustment function picker.
Show the selected function in each adjustment's header, highlight adjustments that are currently live, and start newly added adjustments with their range handles apart so they can be dragged.
Fix adjustment range sliders overlapping their number inputs.

Only enable ESC programming manufacturers that match the configured ESC telemetry protocol, and redesign the manufacturer picker as logo cards.

Explain serial port open failures (usually the port is in use by another program or browser tab) and let a failed open be retried once the port is free.
Prompt for WebUSB DFU access mid-flash on the web build, so a first-time web flash of a USB board can continue.
Fix "Failed to load remote firmware" on the first online load in the web build.
Fix a config restore never saving when the backup replay hits CLI errors.

# 0.0.26

Add Nav Throttle, Altitude Damping and Turn Coordination to the GPS Navigation tab, and default Loiter Radius to 100 m, matching the reworked 0.0.26 firmware GPS Loiter/RTH. Note that the GPS Rescue failsafe now flies home at Nav Throttle; the Failsafe tab's throttle is used only while landing.

Add Failsafe Stage 2 settings (procedure, delay/off delay/throttle low delay/throttle/recovery delay, test switch mode) to the Failsafe tab, and a new GPS Navigation tab (RTH altitude, loiter radius/direction, min satellites, max bank/pitch angle, bearing/altitude gain), both requiring MSP API 22.4 firmware.
Remove the redundant GPS RESCUE switch; rewire to GPS RTH, which now drives the same return-to-home behavior. Relabel the RESC arming-disable flag and its tooltip to GPS_RTH.
Add GPS Fix to the CRSF/S.Port telemetry sensor picker.

Warn before leaving a pending firmware restore. Offer restore, backup-file save, stay or explicit leave actions; protect tab/wizard navigation and desktop close, with a browser unload warning. Failed restores automatically offer to save the buffered settings unless a backup file was already saved.

Retry complete online firmware downloads, including interrupted or empty response bodies, in both flashers. Abort stalled transfers after 60 seconds and retry once before reporting failure.

Support independent bank (10–90°) and pitch (10–75°) limits for ANGLE and TRAINER with MSP API 22.4 firmware; retain shared-limit controls for older firmware.
Show TRAINER in Modes and Conditions without Expert Mode. Make Trainer gain and angle limit available in Profiles without Expert Mode, and clarify how ANGLE, HORIZON and TRAINER differ.

Rename the HEADSPEED/TAILSPEED telemetry sensors to MOTOR1SPEED/MOTOR2SPEED ("Motor 1 RPM"/"Motor 2 RPM").
Rename the (currently hidden) Governor Headspeed adjustment function to Governor RPM.

# 0.0.25

Support the MSP API 22.3 layout, which removes the heli placeholder bytes from eight MSP messages.
Add a CRSF Sensors diagnostic tab.
Add cell count and cell voltages to battery profiles.
Allow negative flap compensation and diff thrust yaw adjustments.
Show SmartFuel Sag Gain in volts instead of percent.
Remove the VTX and sonar/rangefinder leftovers.

# 0.0.24

Show the live runtime servo trim (+N/-N) next to the adjustment badge on the Servos tab, read via the new MSP_SERVO_TRIM.
Add a Finished step to the Firmware Flasher wizard so it's clear when the update (and restore) is complete.
Show online and local firmware loading side by side on the Firmware step.
Fix Documentation page links to point at doc.wingflight.org, and drop the Betaflight and RC Groups entries from the Support panel.

# 0.0.23

Add AUTOHOVER throttle assist fields to the Auto Hover section of the profile UI.
Add servo balance curves to the Curves tab (new Servo category), plus a compare-curve viewer, and a curve indicator on the Servos tab that jumps straight to a servo's curve.
Unify RC channel naming to CH #N across the Mixer, Adjustments, Logic, and Auxiliary channel pickers, and resolve the Mixer's Roll/Pitch/Yaw/Throttle bypass inputs to the pilot's actual mapped channel instead of a fixed order.

# 0.0.22

Add mixer rule roles to the Mixer tab, along with flap-servo support and live-adjustment badges.
Rework the Firmware Flasher into a guided step wizard.
Surface the new BACKUP_RX arming disable flag on the Status tab.
Add a label/tooltip for the TRADITIONAL flight mode.
Add an Auto Hover roll deadband field to the Leveling Settings tab.
Hide the servo geometry correction field where it doesn't apply.
Fix colour styling on the Modes page.

# 0.0.21

Make the backup-before-flash / restore-after-flash wizard reliable across a full flash cycle: pace CLI defaults/save handling correctly, retry post-flash reconnects longer, add a "Select Port" recovery option, and default backups to Dump instead of Diff.
Fix Web Serial losing track of the flight controller's port after it reboots mid-restore, which made restoring fail every time on the web build (desktop was unaffected).
Fix a cached target config being reused even after its source was corrected, so a fixed board config could keep getting (re)flashed stale for up to two hours.

# 0.0.20

Add a CLI-based backup/restore wizard to the CLI tab and Firmware Flasher (Backup/Diff/Dump before flashing, with restore after).
Fix the flashing-completion callback being dropped when a serial flash falls back to DFU, so post-flash steps like restore never ran.

# 0.0.19

Add RX and ESC telemetry wiring auto-detect ("Detect Wiring") to the Receiver and Motors tabs, to help diagnose signal-inversion and pin-swap mismatches.
Refresh UI styling with CSS-variable-based border-radius and color theming for a more consistent look.

# 0.0.18

Add Thrust Vector profile tabs and TV Profile adjustment function.
Generalize the backup RX from SBUS-only into a provider-selectable input, recognizing FBUS, FPort, FPort2, Jeti EX Bus, and CRSF.
Fix ESC Telemetry Protocol tooltip for FBUS.

# 0.0.17

Add Thrust Vector Attitude Hold.
Add Serial Rx (Backup, SBUS) port option and diagnostics.
Split feature-branch development builds into their own tier on the Firmware Flasher tab.
Add "Clone PWM outputs to bus servos" toggle on the Servos tab.

# 0.0.16

Add XACT servo programming tab: scan and configure FrSky XACT servos over FBUS, with multi-servo discovery/selection, live Physical ID/App ID conflict detection, and a field set aligned to FrSky's own configuration tool.

# 0.0.15

Add support for Spektrum SRXL2 ESC.
Fix Flash Firmware button needing two clicks after loading online firmware.
Fix firmware flashing docs link on Firmware Flasher recovery text.

# 0.0.14

Hide Thrust Vector wizard options when the feature is disabled.

# 0.0.13

Fix mixer rule dropdowns overflowing into the next column.
Keep hover tooltips inline with their field and inside their panel.
Add a manual refresh button to the Firmware Flasher release list, bypassing the hourly release-list cache.

# 0.0.12

Fix mixer rule differential being one-sided when Reverse is enabled.
Fix Discord link.

# 0.0.11

Add Thrust Vector configuration, mixer wizard support, and adjustment functions.
Add FBUS/S.Port Sensors diagnostics.
Improve Web Serial/WebUSB support, including Android compatibility, device filtering, and blackbox MSC reboot flow.
Improve mobile layouts for Profiles, Rates, Servos, firmware flashing, dialogs, headers, and Thrust Vector tables.
Remove OSD and CMS UI surfaces.
Link to WingFlight Driver Fixer for USB driver help.

# 0.0.10

Remove tail_rotor_mode; rename main/tail motor naming to motor1/motor2.
Add model-type picker to the Mixer tab (guided airframe presets: Regular Airplane, Flying Wing, V-Tail, Delta Wing, Rudder/Elevator Trainer, Custom).
Fix web-backend GUI global race causing "GUI is not defined" on startup.
Fix NW.js-only zoom call crashing on the web backend.
Move Master into the Development tab; footer wording tweak.

# 0.0.9

Add web-based configurator deployment (Web Serial/WebUSB/Web Bluetooth, PWA support, GitHub Pages hosting).
Add servo trim adjustments for roll/pitch/yaw.
Add effective PID gain preview in Master Gains section.
Reuse gain-curve pool for fixed-wing throttle attenuation (TPA).
Harden USB/serial device reconnect and port-picker behavior.

# 0.0.8

Version bump for release alignment; no configurator-relevant changes this cycle.

# 0.0.7

Fix arming confirmation dialog rendering raw HTML tags as literal text, and add button spacing.

# 0.0.6

Complete the Svelte rewrite of the configurator - all remaining tabs (Mixer, Rates, Profiles, Servos, Sensors, Status, Setup, Power, Logic/Conditions, and more) converted from legacy HTML/JS.
Add Mounting-surface Trim UI (manual entry and auto-detect wizard).
Add throttle range governor support.
Add ready-to-arm surface wiggle.
Add progressive row disclosure to the Conditions tab, matching Adjustments.
Improve Modes page with expert mode and contextual help.
Hide advanced Profiles and Board Alignment options behind expert mode.
Fix save bar not displaying and Profiles page save button.
Remove legacy API hooks.

# 0.0.5

Add AUTO TRIM mode display name.

# 0.0.4

Fix missing channel slot handling.
Add distinct manual and passthrough modes.
Add cross-axis relax configuration.
Add auto-hover flight mode support.
Remove atthold mode.
Improve mode and adjustment selection workflows.

# 0.0.3

ESC Programing
Improve telemetry conditions
IdleUP governor

# 0.0.2

Board Alignment
Remove collective from channel maps
Added in ability to set master gains on roll, pitch and yaw.

# 0.0.1

This is the first _development snapshot_ of the Wingflight Configurator.

## Notes

Wingflight is a fork of Rotorflight, refocused exclusively on fixed-wing 3D
and aerobatic aircraft. This is the first release under the Wingflight name,
starting a fresh release history independent of Rotorflight.

This version is intended to be used for beta-testing only. It may contain
incomplete features or stability issues and is not recommended for end-user
use.

For more information, please join the [Wingflight Discord](https://discord.gg/aEyyAJTXRw/) chat.

## Downloads

- [Wingflight Configurator](https://github.com/WingFlight/wingflight-configurator/releases/tag/snapshot/0.0.1)
- [Wingflight Firmware](https://github.com/WingFlight/wingflight-firmware/releases/tag/snapshot/0.0.1)
- [Wingflight Lua Suite for FrSky Ethos](https://github.com/WingFlight/wingflight-lua-ethos-suite/releases/tag/snapshot/0.0.1)
