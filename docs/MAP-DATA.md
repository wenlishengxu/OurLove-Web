# 地图与城市数据来源

- 世界底图取自 Natural Earth v5.1.2 的 `ne_110m_admin_0_countries`。保留边界几何和名称，坐标精度缩减至小数点后三位，用于城市足迹概览。[底图源文件](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_admin_0_countries.geojson)
- 城市目录取自同版本的 `ne_10m_populated_places_simple`，中文名称优先采用 `ne_50m_populated_places` 的名称字段。目录包括 7,341 个地点，保留源数据中心坐标并四舍五入至小数点后五位。Natural Earth 数据为 Public Domain。[城市坐标源文件](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_10m_populated_places_simple.geojson) · [中文名称字段](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_50m_populated_places.geojson) · [Natural Earth 使用条款](https://www.naturalearthdata.com/about/terms-of-use/)
- 部分中国城市的中文名和省份名补充自 `public-wheels/china-cities`，以拼音及省份匹配名称，坐标沿用 Natural Earth。该仓库使用 MIT License，许可原文见下方。[名称源文件](https://github.com/public-wheels/china-cities/blob/master/china_cities.txt)
- 交互地图使用 Leaflet，按其 BSD-2-Clause 许可证使用。[Leaflet](https://leafletjs.com/) · [许可证](https://github.com/Leaflet/Leaflet/blob/main/LICENSE)

## 中国城市名称数据的 MIT 许可

```text
MIT License

Copyright (c) 2017 Drfish

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```
