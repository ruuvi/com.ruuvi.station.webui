import storage from "./utils/storage";
import React, { useEffect, useState } from "react";
import logger from "./utils/logger";
import {
  Routes,
  Route,
  BrowserRouter,
  useNavigate,
  useLocation,
} from "react-router-dom";
import NetworkApi from "./NetworkApi";
import logo from './img/ruuvi-vector-logo.svg'
import logoDark from './img/ruuvi-vector-logo-dark.svg'
import { Text, HStack, Image, IconButton, useMediaQuery, Box, useBreakpointValue, Button } from "@chakra-ui/react"
import { Provider } from "./components/ui/provider";
import { Toaster } from "./components/ui/toaster";
import { Tooltip } from "./components/ui/tooltip";
import { useColorMode } from "./components/ui/color-mode";
import { ruuviTheme } from "./themes";
import pjson from "./../package.json"
import i18next from "i18next";
import { IoClose } from "react-icons/io5";
import { MdOutlineNightlight, MdFullscreen, MdFullscreenExit } from "react-icons/md";
import { SunIcon } from "./components/ui/chakra-icons";
import cache from "./DataCache";
import { useTranslation } from "react-i18next";
import Store from "./Store";
import { logout } from "./utils/loginUtils";
import AddSensorModal from "./components/dialogs/AddSensorModal";
import SettingsModal from "./components/dialogs/SettingsModal";
import MyAccountModal from "./components/dialogs/MyAccountModal";
import SettingsMenu from "./components/menus/SettingsMenu";
import MobileMenu from "./components/menus/MobileMenu";
import detectForceRefresh from "./utils/detectForceRefresh";
import { isPublicRoute as isPublicRoutePath, isDemoRoute, appPath } from "./utils/env";
import DemoBanner from "./demo/DemoBanner";
const ShareCenter = React.lazy(() => import("./states/ShareCenter"));
const SensorCompare = React.lazy(() => import("./states/SensorCompare"));
const SignIn = React.lazy(() => import("./states/SignIn"));
const Dashboard = React.lazy(() => import("./states/Dashboard"));
const PublicSensor = React.lazy(() => import("./states/PublicSensor"));
const UserMenu = React.lazy(() => import("./components/menus/UserMenu"));
const SensorMenu = React.lazy(() => import("./components/menus/SensorMenu"));


const bottomText = {
  width: "100%",
  textAlign: "center",
  fontFamily: "mulish",
  fontSize: 16,
  fontWeight: 800,
  color: "#c8dbd9",
  marginTop: 20,
}

const versionText = {
  width: "100%",
  textAlign: "center",
  fontFamily: "mulish",
  fontSize: 10,
  fontWeight: 600,
  color: "#c8dbd9",
  paddingBottom: 20,
}

const supportLink = {
  fontFamily: "mulish",
  fontSize: "14px",
  width: "100%",
  textAlign: "center",
  color: "#1f9385",
  textDecoration: "underline",
}

const subscriptionText = {
  fontFamily: "mulish",
  fontSize: 16,
  color: "#8A9E9A",
  fontWeight: "bold",
  marginTop: -15
}


let currColorMode;
// eslint-disable-next-line no-unused-vars
function ColorModeSwitch() {
  const { t } = useTranslation();
  const { colorMode, toggleColorMode } = useColorMode()
  const [isMobile] = useMediaQuery(["(max-width: 1023px)"], { ssr: false })

  if (currColorMode !== colorMode) {
    currColorMode = colorMode;
    try {
      document.querySelector('meta[name="theme-color"]').setAttribute("content", ruuviTheme.newColors.bodyBg[currColorMode].replace(" !important", ""));
    } catch { /* theme-color meta tag may not exist */ }
  }
  return (
    <>
      <Tooltip key="color_mode_tooltip" label={t("color_mode_tooltip")} hasArrow isDisabled={isMobile}>
        <IconButton variant="ghost" style={{ marginRight: 0 }} onClick={() => toggleColorMode()}>
          {colorMode === 'light' ? <MdOutlineNightlight /> : <SunIcon />}
        </IconButton>
      </Tooltip>
    </>
  )
}

function Footer() {
  const { t, i18n } = useTranslation()
  return <>
    <div style={bottomText}><a href={i18n.language === "fi" ? "https://ruuvi.com/fi" : "https://ruuvi.com/"} target="_blank" rel="noreferrer">ruuvi.com</a></div>
    <div style={supportLink}><a href={i18n.language === "fi" ? "https://ruuvi.com/fi/tuki" : "https://ruuvi.com/support"}>{t("support")}</a></div>
    <div style={versionText}>v{pjson.version} <a href="https://f.ruuvi.com/t/5039/9999" target="_blank" rel="noreferrer">{t("changelog")}</a></div>
  </>
}

function Logo(props) {
  const { colorMode } = useColorMode()
  let ruuviLogo = colorMode === "light" ? logo : logoDark
  return (
    <>
      <Image alt="logo" height={30} src={ruuviLogo} fit="scale-down" style={{ cursor: "pointer" }} onClick={() => window.location.href = appPath()} />
      <span style={subscriptionText}>
        {props.subscription.split(" ")[0]}
      </span>
    </>
  )
}

function PublicTopBar() {
  const { t } = useTranslation();
  const [isFullscreen, setIsFullscreen] = React.useState(!!document.fullscreenElement);

  React.useEffect(() => {
    const handleFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <HStack className="topbar" style={{ paddingLeft: "14px", paddingRight: "14px" }} height="60px" justifyContent="space-between" width="100%">
      <HStack gap={2}>
        <Logo subscription="" />
        {new NetworkApi().isStaging() && (
          <Text fontSize="sm" opacity={0.7}>
            (staging)
          </Text>
        )}
      </HStack>
      <HStack gap={2}>
        <IconButton
          aria-label={t("fullscreen")}
          variant="ghost"
          size="sm"
          onClick={toggleFullscreen}
          title={isFullscreen ? t("exit_fullscreen") : t("fullscreen")}
        >
          {isFullscreen ? <MdFullscreenExit size={20} /> : <MdFullscreen size={20} />}
        </IconButton>
        <ColorModeSwitch />
      </HStack>
    </HStack>
  );
}

function loadInitalSettings(forceUpdate, browserLang) {
  new NetworkApi().getSettings(settings => {
    if (settings.result === "success") {
      const newSettings = settings.data.settings || {};
      let previousString = null;
      try {
        previousString = storage.getItem("settings");
      } catch (error) {
        logger.error("Failed to read cached settings", error);
      }
      const newString = JSON.stringify(newSettings);
      const settingsChanged = previousString !== newString;

      storage.setItem("settings", newString);

      const settingsLng = newSettings.PROFILE_LANGUAGE_CODE;
      const targetLanguage = settingsLng || browserLang;
      if (targetLanguage && i18next.language !== targetLanguage) {
        i18next.changeLanguage(targetLanguage);
      }
      if (!settingsLng) {
        new NetworkApi().setSetting("PROFILE_LANGUAGE_CODE", browserLang);
      }
      if (settingsChanged && typeof forceUpdate === "function") {
        forceUpdate();
      }
    } else if (settings.result === "error" && settings.code === "ER_UNAUTHORIZED") {
      if (isPublicRoutePath()) new NetworkApi().removeToken()
      else logout(forceUpdate)
    }
  })
}

export default function App() {
  useEffect(() => {
    if (!isDemoRoute()) cache.init().catch(error => logger.error("Could not initialize cache", error));
  }, []);
  try {
    let cookie = isDemoRoute() ? "" : document.cookie;
    if (cookie) {
      let keys = cookie.split(";")
      keys.forEach(key => {
        if (key.indexOf("station_user=") !== -1) {
          let payload = key.replace("station_user=", "")
          let parsed = JSON.parse(payload)
          if (parsed && parsed.accessToken) {
            let domain = ".ruuvi.com"
            document.cookie = `station_user=;domain=${domain};Max-Age=-99999999`
            document.cookie = `station_status=signedIn;domain=${domain}`
            new NetworkApi().setUser(parsed)
          }
        }
      });
    }
  } catch (e) {
    logger.error("could not parse cookie", e)
  }
  const urlSearchParams = new URLSearchParams(window.location.search);
  const params = Object.fromEntries(urlSearchParams.entries());
  if (params.lng) {
    window.location.href = window.location.href.split("?")[0];
    /*
    const supportedLangs = ["en", "fi", "sv"]
    let lng = params.lng.split("-")[0]
    if (supportedLangs.indexOf(lng) > -1) {
      storage.setItem("selected_language", lng)
      i18next.changeLanguage(lng)
    }
    */
  }

  let browserLanguage = navigator.language || navigator.userLanguage;
  browserLanguage = browserLanguage.substring(0, 2)

  let { i18n } = useTranslation()

  useEffect(() => {
    if (isDemoRoute()) return;
    const cleanup = detectForceRefresh();
    return cleanup
  }, [])

  const [showDialog, setShowDialog] = useState("")

  var user = new NetworkApi().getUser()
  const [reloadSub, setReloadSub] = React.useState(0);
  const [subscription, setSubscription] = useState(null)
  useEffect(() => {
    let cancelled = false;
    let timeoutId;
    async function getSubs() {
      if (cancelled) return;
      if (user) {
        let resp = await new NetworkApi().getSubscription()
        if (cancelled) return;
        if (resp.result === "success") {
          if (resp.data.subscriptions.length === 0) return setSubscription({ subscriptionName: "none" })
          return setSubscription(resp.data.subscriptions[0])
        }
      }
      timeoutId = setTimeout(() => {
        getSubs()
      }, 5000)
    }
    getSubs()
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [reloadSub]); // eslint-disable-line react-hooks/exhaustive-deps
  const [banners, setBanners] = React.useState(null);
  useEffect(() => {
    if (!subscription) return
    (async () => {
      try {
        let notifications = await new NetworkApi().getBanners();
        if (notifications) {
          let notification = notifications.filter(x => x.plan === subscription?.subscriptionName || x.plan === "")
          notification = notification.filter(x => x.key && !Store.getHasSeenBanner(x.key))
          notification = notification.filter(x => {
            if (x.version && x.version !== pjson.version) return false
            return true
          });
          if (notification && notification.length) setBanners(notification)
          else if (banners !== null) setBanners(null)
        }
      } catch (e) {
        logger.error("Could not get notifications", e)
      }
    })()
  }, [subscription]) // eslint-disable-line react-hooks/exhaustive-deps

  const forceUpdate = React.useCallback(() => {
    updateState({});
    setSettingsVersion(v => v + 1);
  }, []);

  useEffect(() => {
    if (!user) return;
    let isActive = true;
    const guardedUpdate = () => {
      if (isActive) forceUpdate();
    };
    const refreshSettings = () => loadInitalSettings(guardedUpdate, browserLanguage);
    refreshSettings();
    const intervalId = setInterval(refreshSettings, 60 * 1000);
    return () => {
      isActive = false;
      clearInterval(intervalId);
    };
  }, [user?.email, browserLanguage, forceUpdate]); // eslint-disable-line react-hooks/exhaustive-deps

  const [, updateState] = React.useState();
  const [settingsVersion, setSettingsVersion] = React.useState(0);

  // public sensor pages have no plan and no menus in the header,
  // and are available without signing in
  let isPublicRoute = isPublicRoutePath()

  if (!user) {
    //goToLoginPage()
    return <Provider>
      <BrowserRouter>
        {isPublicRoute ? <>
          <PublicTopBar />
          <Routes>
            <Route path="/public/:id" element={<PublicSensor />} />
            <Route path="/public-dev/:id" element={<PublicSensor />} />
          </Routes>
          <Footer />
        </> :
          <SignIn loginSuccessful={_data => {
            forceUpdate()
            loadInitalSettings(forceUpdate, browserLanguage)
          }} />}
      </BrowserRouter>
      <Toaster />
    </Provider>
  }

  let getBannerContent = (notification) => {
    let lang = i18n.language || "en"
    return notification[lang] || notification.en
  }

  // get hideTopBar from query params
  let hideTopBar = window.location.search.includes("minimalMode=true")

  return (
    <Provider>
      <BrowserRouter basename={isDemoRoute() ? "/demo" : "/"}>
        {isDemoRoute() && <DemoBanner />}
        {isPublicRoute ? (
          <PublicTopBar />
        ) : hideTopBar ? null : <>
          <HStack className="topbar" style={{ paddingLeft: "14px", paddingRight: "14px" }} height="60px">
            <Logo subscription={subscription?.subscriptionName || ""} />
            <Text>
              {new NetworkApi().isStaging() ? "(staging) " : ""}
            </Text>
            <span style={{ width: "100%", textAlign: "right", marginLeft: "-25px", marginRight: "-4px" }}>
              <TopBar user={user} reloadSub={reloadSub} setShowDialog={setShowDialog} />
            </span>
          </HStack>
          {banners && banners.map(x => {
            return <HStack key={x.key} className="banner" data-version={x.version} style={{ paddingLeft: "18px", paddingRight: "18px" }}>
              <Box flex style={{ textAlign: "center", width: "100%" }} dangerouslySetInnerHTML={{ __html: getBannerContent(x) }}></Box>
              <Box flex style={{ width: "16px" }}>
                <div style={{ cursor: "pointer" }} onClick={() => {
                  Store.setHasSeenBanner(x.key, true)
                  let rest = banners.filter(y => y.key !== x.key)
                  setBanners(rest);
                }}>
                  <IoClose size={24} color="#0aa08a" />
                </div>
              </Box>
            </HStack>
          })}
        </>}
        <div>
          <Routes>
            <Route path="/public/:id" element={<PublicSensor />} />
            <Route path="/public-dev/:id" element={<PublicSensor />} />
            <Route path="/shares" element={<ShareCenter showDialog={showDialog} closeDialog={() => setShowDialog("")} subscription={subscription} />} />
            <Route path="/:id" element={<Dashboard reloadTags={() => { setReloadSub(reloadSub + 1); forceUpdate() }} showDialog={showDialog} closeDialog={() => setShowDialog("")} settingsVersion={settingsVersion} />} />
            <Route path="/" element={<Dashboard reloadTags={() => { setReloadSub(reloadSub + 1); forceUpdate() }} showDialog={showDialog} closeDialog={() => setShowDialog("")} settingsVersion={settingsVersion} />} />
            <Route path="/compare" element={<SensorCompare />} />
          </Routes>
          {hideTopBar ? <div style={{ paddingBottom: 20 }} /> : <Footer />}
        </div>
      </BrowserRouter>
      <AddSensorModal open={showDialog === "addsensor"} onClose={() => setShowDialog("")} updateApp={() => { setReloadSub(reloadSub + 1); forceUpdate() }} />
      <SettingsModal open={showDialog === "settings"} onClose={() => setShowDialog("")} updateApp={() => { setReloadSub(reloadSub + 1); forceUpdate() }} />
      {showDialog === "myaccount" &&
        <MyAccountModal open={true} onClose={() => setShowDialog("")} updateApp={() => { setReloadSub(reloadSub + 1); forceUpdate() }} />
      }
      <Toaster />
    </Provider>
  );
}

function TopBar({ reloadSub, setShowDialog }) {
  const isWideVersion = useBreakpointValue({ base: false, md: true })
  let sensorMenu = <SensorMenu key={reloadSub} small={!isWideVersion}
    addSensor={() => {
      setShowDialog("addsensor")
    }}
  />
  const nav = useNavigate()
  const location = useLocation()
  return <>
    {isWideVersion ?
      <>
        <Button variant="topbar" onClick={() => nav("/")} className={location.pathname === "/" ? "activeNav" : ""}>
          {i18next.t("home")}
        </Button>
        <Button variant="topbar" onClick={() => nav("/compare")} className={location.pathname === "/compare" ? "activeNav" : ""}>
          {i18next.t("compare")}
        </Button>
        <Button variant="topbar" onClick={() => nav("/shares")} className={location.pathname === "/shares" ? "activeNav" : ""}>
          {i18next.t("share_center")}
        </Button>
        {sensorMenu}
        <SettingsMenu openSettings={() => setShowDialog("settings")} />
        <UserMenu settings={() => setShowDialog("settings")} myAccount={() => setShowDialog("myaccount")} />
      </>
      :
      <>
        {sensorMenu}
        <MobileMenu openSettings={() => setShowDialog("settings")} myAccount={() => setShowDialog("myaccount")} />
      </>
    }

  </>
}
