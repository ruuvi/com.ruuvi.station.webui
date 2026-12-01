import React from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import storage from "../utils/storage";

export default function DemoBanner() {
    const { t } = useTranslation();

    function resetDemo() {
        storage.clear();
        window.location.assign("/demo");
    }

    return (
        <Flex
            as="aside"
            aria-label={t("demo_mode", "Demo mode")}
            direction={{ base: "column", sm: "row" }}
            align={{ base: "flex-start", sm: "center" }}
            justify="space-between"
            gap={3}
            px={{ base: 4, md: 6 }}
            py={4}
            bg="teal.800"
            color="white"
            fontFamily="Mulish, sans-serif"
            fontSize="md"
            lineHeight={1.4}
            css={{ "& :focus-visible": { outline: "2px solid white !important", outlineOffset: "2px" } }}
        >
            <Box>
                <Text fontWeight="bold">{t("demo_mode", "Demo mode")}</Text>
                <Text>
                    {t("demo_description", "Explore 90 days of sample data and try changing the settings. Your changes are temporary.")}{" "}
                    <Button variant="link" color="#00c7ba" fontWeight="bold" cursor="pointer" onClick={resetDemo}>
                        {t("demo_reset", "Reset demo")}
                    </Button>
                </Text>
            </Box>
            <Button asChild cursor="pointer">
                <a href="https://ruuvi.com" target="_blank" rel="noopener noreferrer">{t("demo_shop", "Shop")}</a>
            </Button>
        </Flex>
    );
}
