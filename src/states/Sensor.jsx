import React, { useEffect, useMemo, useRef, useState } from "react";
import logger from "../utils/logger";
import NetworkApi from '../NetworkApi'
import PublicSensorApi from '../PublicSensorApi';
import {
    Box,
    Spinner,
    Flex,
} from "@chakra-ui/react"
import 'uplot/dist/uPlot.min.css';
import Graph from "../components/graphs/Graph";
import parse from "../decoder/parser";
import { withTranslation } from 'react-i18next';
import { getUnitHelper, getUnitSettingFor } from "../UnitHelper";
import { exportCSV, exportPDF, exportXLSX } from "../utils/export";
import withRouter from "../utils/withRouter"
import Store from "../Store";
import EditNameDialog from "../components/dialogs/EditNameDialog";
import { uppercaseFirst } from "../TextHelper";
import OffsetDialog from "../components/dialogs/OffsetDialog";
import DurationPicker from "../components/common/DurationPicker";
import notify from "../utils/notify"
import pjson from '../../package.json';
import uploadBackgroundImage from "../BackgroundUploader";
import ScreenSizeWrapper from "../components/common/ScreenSizeWrapper";
import { isAlerting } from "../utils/alertHelper";
import RemoveSensorDialog from "../components/dialogs/RemoveSensorDialog";
import ExportMenu from "../components/menus/ExportMenu";
import UpgradePlanButton from "../components/common/UpgradePlanButton";
import ZoomInfo from "../components/graphs/ZoomInfo";
import SensorTypeVisibilityDialog from "../components/dialogs/SensorTypeVisibilityDialog";
import NotesDialog from "../components/dialogs/NotesDialog";
import PublicSensorDialog from "../components/dialogs/PublicSensorDialog";
import SensorHeader from "../components/sensor/SensorHeader";
import SensorReadingGrid from "../components/sensor/SensorReadingGrid";
import SensorSettings from "../components/sensor/SensorSettings";
import SensorRefreshNotice from "../components/common/SensorRefreshNotice";
import { isThrottled, throttleRetryDelay } from "../utils/requestThrottle";
import { isDemoRoute } from "../utils/env";
import { clampHistoryRange, historyStartTime } from "../utils/historyRange";
import { mergeHistoryMeasurements, nextHistoryPage } from "../utils/historyPagination";
import {
    getAlert,
    getLatestReading,
    getSensorMainFields,
    isSharedSensor,
    sensorHasData,
} from "../utils/sensorHelper";

const graphLoadingOverlay = {
    position: "absolute",
    width: "100%",
    height: "450px",
    zIndex: 1,
}

const graph = {
    position: "relative",
    zIndex: 0,
    paddingLeft: 10,
    float: "left",
    width: "100%",
    height: "450px"
}

let alertDebouncer = {}

function Sensor(props) {
    const { t, sensor, router, isPublic } = props;
    const maxHistoryDays = isPublic
        ? Math.min(pjson.settings.publicSensorMaxHistoryDays, sensor.subscription.maxHistoryDays)
        : sensor.subscription.maxHistoryDays;

    const getInitialGraphKey = () => {
        const queryParams = new URLSearchParams(router.location.search);
        const graphKeyFromUrl = queryParams.get('key');
        const graphUnitKeyFromUrl = queryParams.get('unit');

        let initialGraphKey = "temperature";
        let initialGraphUnitKey = null;
        const keys = getSensorMainFields(sensor);
        if (keys.length > 0) {
            const first = keys[0];
            if (Array.isArray(first)) {
                initialGraphKey = first[0];
                initialGraphUnitKey = first[1];
            } else {
                initialGraphKey = first;
            }
        }

        let graphUnitKey = graphUnitKeyFromUrl || initialGraphUnitKey;
        if (!graphUnitKey) {
            graphUnitKey = getUnitSettingFor(graphKeyFromUrl || initialGraphKey);
        }

        return {
            graphKey: graphKeyFromUrl || initialGraphKey,
            graphUnitKey: graphUnitKeyFromUrl || graphUnitKey,
        };
    };

    const initial = getInitialGraphKey();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [graphKey, setGraphKeyState] = useState(initial.graphKey);
    const [graphUnitKey, setGraphUnitKey] = useState(initial.graphUnitKey);
    const [from, setFrom] = useState(() => clampHistoryRange(Store.getGraphFrom() || 24, maxHistoryDays * 24));
    const [to, setTo] = useState(null);
    const [editName, setEditName] = useState(false);
    const [offsetDialog, setOffsetDialog] = useState(null);
    const [loadingImage, setLoadingImage] = useState(false);
    const [picture, setPicture] = useState(sensor.picture);
    const [graphPDFMode, setGraphPDFMode] = useState(false);
    const [updateGraphKey, setUpdateGraphKey] = useState(0);
    const [sensorVisibilityDialog, setSensorVisibilityDialog] = useState(false);
    const [notesDialog, setNotesDialog] = useState(false);
    const [showRemoveSensor, setShowRemoveSensor] = useState(false);
    const [publicDialog, setPublicDialog] = useState(false);
    const [historyStatus, setHistoryStatus] = useState(null);

    // Refs for values accessed inside async functions to avoid stale closures
    const dataRef = useRef(null);
    dataRef.current = data;
    const fromRef = useRef(from);
    fromRef.current = from;
    const toRef = useRef(to);
    toRef.current = to;
    const propsRef = useRef(props);
    propsRef.current = props;

    const isLoadingRef = useRef(false);
    const chartRef = useRef(null);
    const latestDataUpdateRef = useRef(null);
    const loadDataRef = useRef(null);
    const historyControllerRef = useRef(null);
    const historyResumeRef = useRef(null);

    function isAlertTriggered(type) {
        if (type === "movementCounter") type = "movement";
        if (type === "rssi") type = "signal";
        const alert = getAlert(sensor, type);
        if (!alert) return false;
        return isAlerting(sensor, type);
    }

    const graphData = useMemo(() => {
        const historical = data?.measurements;
        if (!historical?.length) return [];

        const live = to === null && sensorHasData(sensor) ? sensor.measurements[0] : null;
        if (live && live.timestamp > historical[0].timestamp) {
            return [live, ...historical];
        }
        return historical;
    }, [data, to, sensor]);

    function getSelectedUnit(currentGraphKey, currentGraphUnitKey) {
        const gKey = currentGraphKey ?? graphKey;
        const gUnitKey = currentGraphUnitKey ?? graphUnitKey;
        if (gKey === "measurementSequenceNumber") return "";
        const uh = getUnitHelper(gKey);
        if (gUnitKey && uh?.units) {
            const uDef = uh.units.find(u => u.cloudStoreKey === gUnitKey);
            if (uDef) {
                const translatedUnit = t(uDef.translationKey);
                return translatedUnit ? `(${translatedUnit})` : "";
            }
        }
        const unit = uh.unit;
        if (!unit || unit === "") return "";
        return <>({unit})</>
    }

    function getFrom() {
        const since = typeof from === "object" ? from.getTime() : historyStartTime(from);
        return Math.max(since, Date.now() - maxHistoryDays * 86400000);
    }

    function getTo() {
        if (to !== null) return Math.min(to.getTime(), Date.now());
        return new Date().getTime();
    }

    async function loadData(restartHistory = false) {
        // A new sensor/range supersedes the entire previous pagination chain.
        if (restartHistory) {
            historyControllerRef.current?.abort();
            isLoadingRef.current = false;
            historyResumeRef.current = null;
            setHistoryStatus(null);
        }
        if (isLoadingRef.current) return;
        clearTimeout(latestDataUpdateRef.current);

        const currentSensor = propsRef.current.sensor;
        if (currentSensor.subscription.maxHistoryDays === 0) {
            dataRef.current = null;
            setData(null);
            setLoading(false);
            return;
        }

        const controller = new AbortController();
        let refreshDelay = 60000;
        const paginationSize = pjson.settings.dataFetchPaginationSize;
        historyControllerRef.current = controller;
        isLoadingRef.current = true;
        const rangeFrom = fromRef.current;
        const rangeTo = toRef.current;
        const getRangeStart = () => Math.max(typeof rangeFrom === "object"
            ? rangeFrom.getTime() / 1000
            : Math.floor(historyStartTime(rangeFrom) / 1000),
        Math.floor(Date.now() / 1000 - maxHistoryDays * 86400));
        const getRangeEnd = () => Math.floor(Math.min(rangeTo?.getTime() ?? Date.now(), Date.now()) / 1000);
        const trimMeasurements = measurements => {
            const start = getRangeStart();
            const end = getRangeEnd();
            return measurements.filter(measurement => measurement.timestamp >= start && measurement.timestamp <= end);
        };

        if (restartHistory) {
            setLoading(true);
            dataRef.current = null;
            setData(null);
        } else if (dataRef.current) {
            // Prune even when the sensor is offline or the next request fails.
            const measurements = trimMeasurements(dataRef.current.measurements);
            if (measurements.length !== dataRef.current.measurements.length) {
                dataRef.current = { ...dataRef.current, measurements };
                setData(dataRef.current);
            }
        }

        // Show the first readings immediately. Merge fast consecutive pages
        // so we don't sort and redraw the entire history for every cache hit.
        const demo = isDemoRoute();
        let pendingMeasurements = [];
        let publishTimer;
        function publishPage(page) {
            clearTimeout(publishTimer);
            publishTimer = undefined;
            if (controller.signal.aborted || (!page && !pendingMeasurements.length)) return;
            const stateData = dataRef.current;
            let incoming = page?.measurements ?? pendingMeasurements;
            if (page && pendingMeasurements.length) incoming = pendingMeasurements.concat(incoming);
            pendingMeasurements = [];
            const measurements = mergeHistoryMeasurements(stateData?.measurements || [], incoming);
            const newData = { ...(stateData || page), measurements: trimMeasurements(measurements) };
            dataRef.current = newData;
            setData(newData);
        }

        function applyResponse(resp) {
            if (controller.signal.aborted) return false;
            if (isThrottled(resp)) {
                setHistoryStatus("throttled");
                refreshDelay = throttleRetryDelay(resp);
            } else if (resp.result === "success") {
                if (currentSensor.sensor !== resp.data.sensor) return false;
                setHistoryStatus(null);
                Object.keys(currentSensor).filter(x => x.startsWith("offset")).forEach(x => {
                    resp.data[x] = currentSensor[x];
                });
                const page = parse(resp.data);
                if (!isPublic && (demo || page.fromCache || page.measurements.length >= paginationSize) &&
                    dataRef.current?.measurements.length) {
                    pendingMeasurements.push(...page.measurements);
                    // A network request may follow the cached pages. Don't hide
                    // completed readings while waiting for it.
                    if (!demo) publishTimer ??= setTimeout(publishPage, 100);
                } else publishPage(page);
                return true;
            } else if (resp.result === "error") {
                if (resp.code) {
                    setHistoryStatus(null);
                    notify.error(propsRef.current.t([`UserApiError.${resp.code}`, "something_went_wrong"]));
                } else {
                    setHistoryStatus("unavailable");
                }
            }
            return false;
        }

        try {
            if (isPublic) {
                const since = getRangeStart();
                const until = getRangeEnd();
                if (until < since) return;
                const resp = await new PublicSensorApi().getHistory(
                    currentSensor.sensor, since, until,
                    [rangeFrom, rangeTo, maxHistoryDays, currentSensor.subscription.maxResolutionMinutes],
                    controller.signal
                );
                applyResponse(resp);
                return;
            }

            const resume = historyResumeRef.current;
            const initialLoad = dataRef.current === null || restartHistory || resume !== null;
            // Keep the lower bound fixed across authenticated history pages.
            const since = Math.max(getRangeStart(), resume?.since ??
                (!initialLoad && dataRef.current?.measurements?.length
                    ? dataRef.current.measurements[0].timestamp + 1 : getRangeStart()));
            async function load(until = getRangeEnd()) {
                if (controller.signal.aborted) return;
                if (until < since) {
                    historyResumeRef.current = null;
                    return;
                }
                // Resume unfinished history after throttling or network errors.
                if (initialLoad) historyResumeRef.current = { since, until };
                const resp = await new NetworkApi().getAsync(
                    currentSensor.sensor, since, until,
                    { mode: "mixed", limit: paginationSize }, controller.signal
                );
                if (controller.signal.aborted) return;
                // Use raw timestamps before decoding can remove invalid readings.
                const nextUntil = initialLoad && resp.result === "success" && resp.data.sensor === currentSensor.sensor
                    ? nextHistoryPage(resp.data, since, until, paginationSize) : null;
                if (applyResponse(resp)) {
                    if (nextUntil !== null) await load(nextUntil);
                    else historyResumeRef.current = null;
                }
            }
            await load(resume?.until ?? getRangeEnd());
        } catch (e) {
            if (!controller.signal.aborted) {
                setHistoryStatus("unavailable");
                logger.error("err", e);
            }
        } finally {
            // An old request must not change the new load's state or timer.
            publishPage();
            if (!controller.signal.aborted) {
                isLoadingRef.current = false;
                setLoading(false);
                latestDataUpdateRef.current = setTimeout(() => loadDataRef.current(), refreshDelay);
            }
        }
    }
    loadDataRef.current = loadData;

    // componentDidMount — intentionally only runs on mount
    useEffect(() => {
        const queryParams = new URLSearchParams(router.location.search);
        const paramValue = queryParams.get('scrollTo');
        let scrollTimeout;
        if (paramValue) {
            scrollTimeout = setTimeout(() => {
                const targetElement = document.getElementById(paramValue);
                if (targetElement) {
                    window.scrollTo({ top: targetElement.offsetTop, behavior: 'smooth' });
                }
            }, 100);
        } else {
            window.scrollTo(0, 0);
        }

        return () => clearTimeout(scrollTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // One initial load per sensor, with cleanup for all outstanding pages.
    useEffect(() => {
        setPicture(propsRef.current.sensor.picture);
        const selection = typeof fromRef.current === "object"
            ? { from: fromRef.current, to: toRef.current || new Date() } : fromRef.current;
        const range = clampHistoryRange(selection, maxHistoryDays * 24);
        fromRef.current = typeof range === "object" ? range.from : range;
        toRef.current = typeof range === "object" ? range.to : null;
        setFrom(fromRef.current);
        setTo(toRef.current);
        loadDataRef.current(true);
        return () => {
            historyControllerRef.current?.abort();
            clearTimeout(latestDataUpdateRef.current);
        };
    }, [sensor.sensor, maxHistoryDays, sensor.subscription.maxResolutionMinutes]);
    // document title
    useEffect(() => {
        document.title = "Ruuvi Sensor: " + sensor.name;
    }, [sensor.name]);

    function setGraphKey(key) {
        let newGraphKey = key;
        let unitKey = null;
        if (Array.isArray(key)) {
            newGraphKey = key[0];
            unitKey = key[1];
        }
        const params = new URLSearchParams(router.location.search);
        if (newGraphKey) params.set("key", newGraphKey);
        else params.delete("key");

        if (!unitKey) unitKey = getUnitSettingFor(newGraphKey);
        if (unitKey) params.set("unit", unitKey);
        else params.delete("unit");

        router.navigate({ search: params.toString() }, { replace: true });

        const currentKeyHasNoData = !dataRef.current?.measurements?.some(
            m => m.parsed && m.parsed[graphKey] !== undefined
        );

        setGraphKeyState(newGraphKey);
        setGraphUnitKey(unitKey);
        if (currentKeyHasNoData) setUpdateGraphKey(prev => prev + 1);
    }

    function updateFrom(v) {
        const range = clampHistoryRange(v, maxHistoryDays * 24);
        if (typeof range === "object") {
            fromRef.current = range.from;
            setFrom(range.from);
            toRef.current = range.to;
            setTo(range.to);
        } else {
            fromRef.current = range;
            toRef.current = null;
            setFrom(range);
            setTo(null);
        }
        Store.setGraphFrom(range);
        loadDataRef.current(true);
    }

    function updateAlert(alert, prevEnabled) {
        let prev = null;
        if (alertDebouncer[alert.sensor + alert.type]) {
            prev = JSON.parse(JSON.stringify(alertDebouncer[alert.sensor + alert.type]));
        }
        const ts = new Date().getTime();
        alertDebouncer[alert.sensor + alert.type] = { alert, prevEnabled, timestamp: ts };
        let executeAfter = 0;
        if (prev && prev.timestamp + 1000 > new Date().getTime()) executeAfter = 1000;

        setTimeout(() => {
            if (alertDebouncer[alert.sensor + alert.type].timestamp !== ts) {
                logger.log("newer alert debouncer, skipping");
                return;
            }
            var offToOn = alert.enabled;
            const updatedSensor = JSON.parse(JSON.stringify(propsRef.current.sensor));
            const alertIdx = updatedSensor.alerts.findIndex(x => x.sensor === alert.sensor && x.type === alert.type);
            if (alertIdx !== -1) {
                offToOn = !prevEnabled && alert.enabled;
                updatedSensor.alerts[alertIdx] = alert;
            } else {
                updatedSensor.alerts.push(alert);
            }
            propsRef.current.updateSensor(updatedSensor);
            setUpdateGraphKey(prev => prev + 1);
            new NetworkApi().setAlert({ ...alert, sensor: propsRef.current.sensor.sensor }, resp => {
                switch (resp.result) {
                    case "success":
                        notify.success(propsRef.current.t(offToOn ? "alert_enabled" : "successfully_saved"));
                        break;
                    case "error":
                        notify.error(propsRef.current.t(`UserApiError.${resp.code}`));
                        break;
                    default:
                }
            });
        }, executeAfter);
    }

    function exportCSVHandler() {
        exportCSV(dataRef.current, sensor.name, t);
    }

    async function exportPDFHandler() {
        if (graphPDFMode) return;
        setGraphPDFMode(true);
        const fromTime = getFrom();
        const toTime = to || new Date().getTime();
        try {
            await exportPDF(sensor, dataRef.current, graphData, graphKey, fromTime, toTime, chartRef.current, t, () => {
                setGraphPDFMode(false);
            });
        } catch (error) {
            logger.error("PDF export failed", error);
            notify.error(t("something_went_wrong"));
        }
    }

    function exportXLSXHandler() {
        exportXLSX(dataRef.current, sensor.name, t);
    }

    const lastReading = getLatestReading(sensor) || {};
    const shared = isSharedSensor(sensor);
    const sensorSubscription = sensor?.subscription;
    const freeMode = sensor?.subscription.maxHistoryDays === 0;
    const publicReadingsOnly = isPublic && freeMode;
    const noHistoryStrKey = freeMode ? "no_data_free_mode" : "no_data_in_range";
    const noHistoryStr = t(noHistoryStrKey).split("\n").map(x => <div key={x}>{x}</div>);

    const tnpGetAlert = (x) => {
        const dataKey = x === "movement" ? "movementCounter" : x === "signal" ? "rssi" : x;
        if (lastReading[dataKey] === undefined) return null;
        return getAlert(sensor, x);
    };

    const graphCtrl = () => (
        <>
            <ZoomInfo />
            {!isPublic && (
                <ExportMenu buttonText={uppercaseFirst(t("export"))} enablePDF={sensorSubscription.pdfExportAllowed} disabled={loading && isDemoRoute()} onClick={val => {
                    switch (val) {
                        case "XLSX": exportXLSXHandler(); break;
                        case "PDF": exportPDFHandler(); break;
                        default: exportCSVHandler();
                    }
                }} />
            )}
            <DurationPicker value={typeof from === "object" ? { from, to } : from} showMaxHours={maxHistoryDays * 24} onChange={v => updateFrom(v)} />
        </>
    );

    const graphTitle = (mobile) => {
        const uh = getUnitHelper(graphKey);
        let mainLabel = uh ? t(uh.label) : "";
        let unitPart = getSelectedUnit();

        if (graphUnitKey && uh?.units) {
            const uDef = uh.units.find(u => u.cloudStoreKey === graphUnitKey);
            if (uDef) {
                const uhWithUnit = getUnitHelper(graphKey, false, graphUnitKey);
                if (uhWithUnit && uhWithUnit.label) mainLabel = t(uhWithUnit.label);
                unitPart = uhWithUnit.unit ? <>({uhWithUnit.unit})</> : "";
            }
        }

        return <div style={{ marginLeft: 30 }}>
            <span className="graphLengthText" style={{ fontSize: mobile ? "20px" : "24px" }}>{mainLabel}</span>
            {!mobile && <br />}
            <span className="graphInfo" style={{ marginLeft: mobile ? 6 : undefined }}>{unitPart}</span>
        </div>;
    };

    const mainSensorFields = getSensorMainFields(sensor);

    return (
        <Box>
            <Box minHeight={isPublic || freeMode ? "auto" : 1500} maxW={publicReadingsOnly ? "1000px" : undefined} mx="auto" pb={isPublic ? 8 : 0}>
                <Box overflow="hidden" pt={{ base: "5px", md: "35px" }} backgroundPosition="center" paddingLeft={{ base: "10px", md: "20px", lg: "50px" }} paddingRight={{ base: "10px", md: "20px", lg: "50px" }}>
                    <SensorRefreshNotice status={historyStatus || props.refreshStatus} />
                    <SensorHeader
                        sensor={sensor}
                        t={t}
                        isPublic={isPublic}
                        prev={props.prev}
                        next={props.next}
                        lastUpdateTime={lastReading.timestamp}
                        isAlertTriggered={isAlertTriggered}
                        loadingImage={loadingImage}
                        picture={picture}
                        fileUploadChange={f => {
                            const previousPicture = picture;
                            setLoadingImage(true);
                            uploadBackgroundImage(sensor, f, t, preview => setPicture(preview), result => {
                                setLoadingImage(false);
                                setPicture(result || previousPicture);
                            });
                        }}
                    />
                    <div>
                        <SensorReadingGrid
                            fields={mainSensorFields}
                            latestReading={lastReading}
                            graphKey={graphKey}
                            graphUnitKey={graphUnitKey}
                            isAlertTriggered={isAlertTriggered}
                            onFieldClick={setGraphKey}
                            readOnly={freeMode}
                        />

                        {sensor.subscription.maxHistoryDays !== 0 &&
                            <>
                                <ScreenSizeWrapper>
                                    <div style={{ marginTop: 30 }} id="history">
                                        <table width="100%">
                                            <tbody>
                                                <tr>
                                                    <td>{graphTitle()}</td>
                                                    <td>
                                                        <Flex justify="end" gap={"6px"}>
                                                            {graphCtrl()}
                                                        </Flex>
                                                    </td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </ScreenSizeWrapper>
                                <ScreenSizeWrapper isMobile>
                                    <div style={{ marginTop: 30, marginBottom: -10 }} id="history">
                                        {graphTitle(true)}
                                        <table width="100%" style={{ marginTop: "10px" }}>
                                            <tbody>
                                                <tr>
                                                    <td>
                                                        <Flex justify="end" flexWrap="wrap" gap={"6px"}>
                                                            {graphCtrl(true)}
                                                        </Flex>
                                                    </td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </ScreenSizeWrapper>
                            </>}
                        {freeMode ? (
                            (!isPublic || !sensorHasData(sensor)) && <Box py={8} textAlign="center" className="nodatatext">
                                {sensorHasData(sensor) ? noHistoryStr : t("no_data")}
                                {!shared && !isPublic && sensorHasData(sensor) && <Box mt={2}>
                                    <UpgradePlanButton />
                                </Box>}
                            </Box>
                        ) : <Box height={520}>
                            <> {!loading && (!data || !data?.measurements?.length) ? (
                                !historyStatus && <center style={{ paddingTop: 240, height: 450 }} className="nodatatext">{noHistoryStr}</center>
                            ) : (
                                <Box ml={-5} mr={-5}>
                                    {loading &&
                                        <div style={graphLoadingOverlay}>
                                            <div style={{ fontFamily: "montserrat", fontSize: 16, fontWeight: "bold", height: "100%", textAlign: "center" }}><div style={{ position: "relative", top: "45%" }}><Spinner size="xl" /></div></div>
                                        </div>
                                    }
                                    <div style={graph}>
                                        {data?.measurements?.length &&
                                            <Graph
                                                overrideColorMode={graphPDFMode ? "light" : null}
                                                width={graphPDFMode ? 1017 : null}
                                                key={"sensor_graph" + updateGraphKey}
                                                unit={getSelectedUnit()}
                                                setRef={(ref) => { chartRef.current = ref; }}
                                                alert={tnpGetAlert(graphKey)}
                                                dataKey={graphKey}
                                                unitKey={graphUnitKey}
                                                dataName={(() => {
                                                    const uh = getUnitHelper(graphKey);
                                                    if (graphUnitKey && uh?.units) {
                                                        const uDef = uh.units.find(u => u.cloudStoreKey === graphUnitKey);
                                                        if (uDef) {
                                                            const translatedUnit = t(uDef.translationKey);
                                                            const unit = translatedUnit || uDef.translationKey;
                                                            return unit ? `${t(uh.label)} (${unit})` : t(uh.label);
                                                        }
                                                    }
                                                    return t(uh.label);
                                                })()}
                                                data={graphData}
                                                loading={loading}
                                                height={450} cursor={true}
                                                from={getFrom()}
                                                to={getTo()}
                                            />
                                        }
                                    </div>
                                </Box>
                            )}
                            </>
                        </Box>}
                    </div>
                </Box>
                {!isPublic && <SensorSettings
                    sensor={sensor}
                    t={t}
                    latestReading={lastReading}
                    mainSensorFields={mainSensorFields}
                    isShared={shared}
                    updateAlert={updateAlert}
                    setGraphKey={setGraphKey}
                    onEditName={() => setEditName(true)}
                    onEditNotes={() => setNotesDialog(true)}
                    onEditVisibility={() => setSensorVisibilityDialog(true)}
                    onMakePublicClick={() => setPublicDialog(true)}
                    onOffsetClick={setOffsetDialog}
                    onRemoveClick={() => setShowRemoveSensor(true)}
                />}
                {!isPublic && <>
                    <EditNameDialog open={editName} onClose={() => setEditName(false)} sensor={sensor} updateSensor={props.updateSensor} />
                    <OffsetDialog open={offsetDialog} onClose={() => setOffsetDialog(null)} sensor={sensor} offsets={{ "Humidity": sensor.offsetHumidity, "Pressure": sensor.offsetPressure, "Temperature": sensor.offsetTemperature }} lastReading={lastReading} updateSensor={props.updateSensor} />
                    <RemoveSensorDialog open={showRemoveSensor} onClose={() => setShowRemoveSensor(false)} sensor={sensor} updateSensor={props.updateSensor} t={t} remove={() => props.remove()} />
                    <SensorTypeVisibilityDialog
                        sensor={sensor}
                        open={sensorVisibilityDialog}
                        onClose={() => setSensorVisibilityDialog(false)}
                        updateSensor={props.updateSensor}
                    />
                    <NotesDialog
                        open={notesDialog}
                        onClose={() => setNotesDialog(false)}
                        sensor={sensor}
                        updateSensor={props.updateSensor}
                    />
                    <PublicSensorDialog open={publicDialog} onClose={() => setPublicDialog(false)} sensor={sensor} updateSensor={props.updateSensor} />
                </>}
            </Box>
        </Box>
    );
}

export default withRouter(withTranslation()(Sensor));
