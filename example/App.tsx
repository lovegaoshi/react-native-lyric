// import "./wdyr"; // <--- first import

import React, { useState } from "react";
import { Text, View, StyleSheet, Button } from "react-native";
import Constants from "expo-constants";
import lrc from "../tests/yrc";

import { Lrc, KaraokeMode } from "react-native-lyric";
import useTimer from "./time";

export default function App() {
  const { currentMillisecond, setCurrentMillisecond, reset, play, pause } =
    useTimer(5);
  const [useSkia, setUseSkia] = useState(true);
  return (
    <View style={styles.container}>
      <Text style={styles.paragraph}>current time: {currentMillisecond}</Text>
      <View style={{ flexDirection: "row", justifyContent: "center", paddingBottom: 20 }}>
        <Button title="reset" onPress={reset} />
        <Button title="play" onPress={play} />
        <Button title="pause" onPress={pause} />
        <Button
          title={useSkia ? "renderer: skia" : "renderer: reanimated"}
          onPress={() => setUseSkia((v) => !v)}
        />
      </View>
      <Lrc
        spring
        useSkia={useSkia}
        lrc={lrc}
        currentTime={currentMillisecond}
        autoScroll
        autoScrollAfterUserScroll={500}
        karaokeMode={KaraokeMode.OnlyRealKaraoke}
        onPress={() => console.log('window pressed')}
        onLinePress={console.log}
        activeFontSize={22}
        fontSize={20}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    paddingTop: Constants.statusBarHeight,
    backgroundColor: "#ecf0f1",
    padding: 8,
  },
  paragraph: {
    margin: 24,
    fontSize: 18,
    fontWeight: "bold",
    textAlign: "center",
  },
});
